import type { ReplyOption, Usage } from "@/lib/schema";

export enum TrayStatus {
  Idle = "idle",
  Loading = "loading",
  Ready = "ready",
  Error = "error",
}

export type Tray =
  | { status: TrayStatus.Idle }
  | { status: TrayStatus.Loading; chatId: string }
  | {
      status: TrayStatus.Ready;
      chatId: string;
      options: ReplyOption[];
      bestIndex: number;
      /** Why the best move may be not replying at all. */
      noReply?: string;
      usage: Usage;
    }
  | { status: TrayStatus.Error; chatId: string; message: string };

export const IDLE_TRAY: Tray = { status: TrayStatus.Idle };
