import { z } from "zod";
import {
  RawAttachmentSchema,
  RawCallSchema,
  RawEmbedSchema,
  RawEmojiSchema,
  RawMessageSchema,
  RawPollSchema,
  RawStickerSchema,
  type RawMessage,
} from "./discord";

/**
 * Minimal Discord gateway (websocket) client for a user account, run in the browser.
 * Handles heartbeats, resume after drops, server-requested reconnects and backoff, and
 * surfaces only the DM events the app uses.
 */

const DEFAULT_GATEWAY_URL = "wss://gateway.discord.gg";
const QUERY = "/?v=10&encoding=json";
const MAX_BACKOFF_MS = 30_000;

enum Op {
  Dispatch = 0,
  Heartbeat = 1,
  Identify = 2,
  Resume = 6,
  Reconnect = 7,
  InvalidSession = 9,
  Hello = 10,
  HeartbeatAck = 11,
}

enum CloseCode {
  Normal = 1000,
  /** Our own code for "drop this socket but keep the session resumable". */
  ResumeLater = 4900,
  AuthenticationFailed = 4004,
  InvalidSeq = 4007,
  SessionTimedOut = 4009,
}

/** Why Discord (or we) closed the socket, in words a person can act on. */
const CLOSE_REASONS: Record<number, string> = {
  1000: "Connection closed",
  1001: "Discord went away",
  1006: "Network dropped",
  4000: "Discord had an unknown error",
  4002: "Discord couldn't read a message from the app",
  4003: "Sent data before logging in",
  4004: "Discord rejected the token",
  4005: "Logged in twice on one connection",
  4007: "Session out of sync",
  4008: "Sending too fast (rate limited)",
  4009: "Session timed out",
};

export enum GatewayStatus {
  Offline = "offline",
  Connecting = "connecting",
  Live = "live",
  OtherTab = "other_tab",
  AuthFailed = "auth_failed",
}

const Frame = z.object({
  op: z.number(),
  d: z.unknown().optional(),
  s: z.number().nullish(),
  t: z.string().nullish(),
});
const HelloData = z.object({ heartbeat_interval: z.number() });
const ReadyData = z.object({ session_id: z.string(), resume_gateway_url: z.string() });
const MessageCreateData = RawMessageSchema.extend({ channel_id: z.string() });
const MessageUpdateData = z.object({
  id: z.string(),
  channel_id: z.string(),
  content: z.string().optional(),
  attachments: z.array(RawAttachmentSchema).optional(),
  sticker_items: z.array(RawStickerSchema).optional(),
  embeds: z.array(RawEmbedSchema).optional(),
  poll: RawPollSchema.nullish(),
  /** Sent when a call ends, with everyone who joined. */
  call: RawCallSchema.nullish(),
  edited_timestamp: z.string().nullish(),
});
const MessageDeleteData = z.object({ id: z.string(), channel_id: z.string() });
const TypingStartData = z.object({ channel_id: z.string(), user_id: z.string() });
const ReactionData = z.object({
  channel_id: z.string(),
  message_id: z.string(),
  user_id: z.string().optional(),
  emoji: RawEmojiSchema.optional(),
});
const PinsUpdateData = z.object({ channel_id: z.string() });

export type MessagePatch = z.infer<typeof MessageUpdateData>;

export enum ReactionEventKind {
  Add = "add",
  Remove = "remove",
  RemoveAll = "remove_all",
  RemoveEmoji = "remove_emoji",
}

const REACTION_EVENTS = new Map<string, ReactionEventKind>([
  ["MESSAGE_REACTION_ADD", ReactionEventKind.Add],
  ["MESSAGE_REACTION_REMOVE", ReactionEventKind.Remove],
  ["MESSAGE_REACTION_REMOVE_ALL", ReactionEventKind.RemoveAll],
  ["MESSAGE_REACTION_REMOVE_EMOJI", ReactionEventKind.RemoveEmoji],
]);

export type ReactionEvent = { kind: ReactionEventKind } & z.infer<typeof ReactionData>;

export type GatewayHandlers = {
  /** `detail` explains the last disconnect while reconnecting or after a fatal close. */
  onStatus: (status: GatewayStatus, detail: string | null) => void;
  /** A brand-new session (not a resume): events may have been missed, so catch up. */
  onReady: () => void;
  onMessageCreate: (channelId: string, message: RawMessage) => void;
  onMessageUpdate: (patch: MessagePatch) => void;
  onMessageDelete: (channelId: string, messageId: string) => void;
  onTypingStart: (channelId: string, userId: string) => void;
  onReaction: (event: ReactionEvent) => void;
  /** A message in the channel was pinned or unpinned. */
  onPinsUpdate: (channelId: string) => void;
};

export class DiscordGateway {
  private ws: WebSocket | null = null;
  private seq: number | null = null;
  private sessionId: string | null = null;
  private resumeUrl: string | null = null;
  private heartbeat: ReturnType<typeof setTimeout> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private awaitingAck = false;
  private attempts = 0;
  private stopped = true;
  /** Set when we drop the socket ourselves, so the close is explained by our reason. */
  private dropReason: string | null = null;
  private lastDetail: string | null = null;

  constructor(
    private readonly token: string,
    private readonly handlers: GatewayHandlers,
    private readonly gatewayUrl: string = DEFAULT_GATEWAY_URL,
  ) {}

  start() {
    this.stopped = false;
    this.connect();
  }

  stop() {
    this.stopped = true;
    this.clearTimers();
    const ws = this.ws;
    this.ws = null;
    ws?.close(CloseCode.Normal);
    this.handlers.onStatus(GatewayStatus.Offline, null);
  }

  private connect() {
    const resuming = this.sessionId !== null && this.resumeUrl !== null;
    const base = resuming ? this.resumeUrl! : this.gatewayUrl;
    this.handlers.onStatus(GatewayStatus.Connecting, this.lastDetail);

    const ws = new WebSocket(`${base.replace(/\/+$/, "")}${QUERY}`);
    this.ws = ws;
    ws.onmessage = (e) => {
      if (this.ws === ws && typeof e.data === "string") this.onFrame(e.data, resuming);
    };
    ws.onclose = (e) => {
      if (this.ws === ws) this.onClose(e.code, e.reason);
    };
  }

  private send(op: Op, d: unknown) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ op, d }));
  }

  private onFrame(raw: string, resuming: boolean) {
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      return;
    }
    const frame = Frame.safeParse(json);
    if (!frame.success) return;
    const { op, d, s, t } = frame.data;
    if (typeof s === "number") this.seq = s;

    switch (op) {
      case Op.Hello: {
        const hello = HelloData.safeParse(d);
        if (!hello.success) return;
        this.startHeartbeat(hello.data.heartbeat_interval);
        if (resuming) {
          this.send(Op.Resume, { token: this.token, session_id: this.sessionId, seq: this.seq });
        } else {
          this.identify();
        }
        return;
      }
      case Op.HeartbeatAck:
        this.awaitingAck = false;
        return;
      case Op.Heartbeat:
        this.send(Op.Heartbeat, this.seq);
        return;
      case Op.Reconnect:
        this.dropSocket(CloseCode.ResumeLater, "Discord asked the app to reconnect");
        return;
      case Op.InvalidSession:
        if (d !== true) this.resetSession();
        this.dropSocket(CloseCode.ResumeLater, "Discord ended the session");
        return;
      case Op.Dispatch:
        if (t) this.onDispatch(t, d);
        return;
    }
  }

  private identify() {
    this.send(Op.Identify, {
      token: this.token,
      properties: { os: navigator.platform || "unknown", browser: "CuckGPT", device: "" },
      presence: { status: "unknown", since: 0, activities: [], afk: false },
      compress: false,
    });
  }

  private onDispatch(type: string, d: unknown) {
    switch (type) {
      case "READY": {
        const ready = ReadyData.safeParse(d);
        if (!ready.success) return;
        this.sessionId = ready.data.session_id;
        this.resumeUrl = ready.data.resume_gateway_url;
        this.attempts = 0;
        this.lastDetail = null;
        this.handlers.onStatus(GatewayStatus.Live, null);
        this.handlers.onReady();
        return;
      }
      case "RESUMED":
        this.attempts = 0;
        this.lastDetail = null;
        this.handlers.onStatus(GatewayStatus.Live, null);
        return;
      case "MESSAGE_CREATE": {
        const msg = MessageCreateData.safeParse(d);
        if (msg.success) this.handlers.onMessageCreate(msg.data.channel_id, msg.data);
        return;
      }
      case "MESSAGE_UPDATE": {
        const patch = MessageUpdateData.safeParse(d);
        if (patch.success) this.handlers.onMessageUpdate(patch.data);
        return;
      }
      case "MESSAGE_DELETE": {
        const del = MessageDeleteData.safeParse(d);
        if (del.success) this.handlers.onMessageDelete(del.data.channel_id, del.data.id);
        return;
      }
      case "TYPING_START": {
        const typing = TypingStartData.safeParse(d);
        if (typing.success) this.handlers.onTypingStart(typing.data.channel_id, typing.data.user_id);
        return;
      }
      case "CHANNEL_PINS_UPDATE": {
        const pins = PinsUpdateData.safeParse(d);
        if (pins.success) this.handlers.onPinsUpdate(pins.data.channel_id);
        return;
      }
    }
    const reactionKind = REACTION_EVENTS.get(type);
    if (reactionKind) {
      const reaction = ReactionData.safeParse(d);
      if (reaction.success) this.handlers.onReaction({ kind: reactionKind, ...reaction.data });
    }
  }

  private startHeartbeat(intervalMs: number) {
    this.clearHeartbeat();
    this.awaitingAck = false;
    const beat = () => {
      if (this.awaitingAck) {
        // No ack since the last beat: the connection is a zombie.
        this.dropSocket(CloseCode.ResumeLater, "Discord stopped answering heartbeats");
        return;
      }
      this.awaitingAck = true;
      this.send(Op.Heartbeat, this.seq);
      this.heartbeat = setTimeout(beat, intervalMs);
    };
    this.heartbeat = setTimeout(beat, intervalMs * Math.random());
  }

  /** Closes the current socket; `onClose` then schedules the reconnect. */
  private dropSocket(code: CloseCode, reason: string) {
    this.dropReason = reason;
    this.ws?.close(code);
  }

  private onClose(code: number, reason: string) {
    this.clearHeartbeat();
    this.ws = null;
    const ours = code === CloseCode.ResumeLater ? this.dropReason : null;
    this.dropReason = null;
    if (this.stopped) return;

    const explained = ours ?? CLOSE_REASONS[code] ?? `Disconnected (code ${code})`;
    this.lastDetail = reason ? `${explained}: ${reason}` : explained;
    console.warn(`[discord gateway] closed ${code}${reason ? ` (${reason})` : ""}: ${this.lastDetail}`);

    if (code === CloseCode.AuthenticationFailed) {
      this.stopped = true;
      this.handlers.onStatus(GatewayStatus.AuthFailed, this.lastDetail);
      return;
    }
    if (code === CloseCode.InvalidSeq || code === CloseCode.SessionTimedOut) this.resetSession();

    const delay = Math.min(1000 * 2 ** this.attempts, MAX_BACKOFF_MS) * (0.5 + Math.random() / 2);
    this.attempts++;
    this.handlers.onStatus(GatewayStatus.Connecting, this.lastDetail);
    this.reconnectTimer = setTimeout(() => this.connect(), delay);
  }

  private resetSession() {
    this.sessionId = null;
    this.resumeUrl = null;
    this.seq = null;
  }

  private clearHeartbeat() {
    if (this.heartbeat) clearTimeout(this.heartbeat);
    this.heartbeat = null;
  }

  private clearTimers() {
    this.clearHeartbeat();
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
  }
}
