<p align="center"><img src="src/app/icon.svg" width="80" alt=""></p>

# CuckGPT

She texted you forty minutes ago. You've opened it twice. You have nothing.

CuckGPT answers her in your voice while you sit in the corner and watch. Named after the chair.

## What it does

- Writes like you. It learns how you text.
- Gives you a few options and picks the one you'd actually send. Nobody needs "my love, my everything" in response to "did u eat".
- Plugs into Discord. Her messages show up live, including "Maya is typing…", which is now its problem.
- Autopilot replies for you. It waits for her to finish, waits a believable amount of time so you don't look unemployed, then sends. There's a skip button in case it's about to say something insane.
- Sees her pics. It'll say the outfit is cute. It won't say what you think about the shoes.

## Setup

```bash
git clone https://github.com/firstfault/cuckgpt
cd cuckgpt
npm install
cp .env.example .env.local   # add your ANTHROPIC_API_KEY
npm run dev
```

Open http://localhost:3000 and fill in **Voice & settings**. Be honest. It works better when you admit you send seven messages in a row. For Discord, paste your account token there and hit **Import from Discord**.

## FAQ

**Will I get banned from Discord?** Possibly. Automating a personal account breaks Discord's rules, and autopilot is the most bannable thing here. Don't use an account you'd cry about.

**Is this a good idea?** No. But you were going to leave her on read for six hours anyway.

**Can she use it on me?** She might already be.

**Can I host it?** Don't. There's no login, so anyone with the URL gets free replies on your API key.

---

Next.js and Claude. Your chats stay in your browser. Not affiliated with Discord, Anthropic, or any chair manufacturer.
