# How I built an AI news filter

## The Problem: Everything Is Loud
Every platform wants your eyeballs.  
News sites, “creators,” brands, bots, all fighting for brain time.

Most of it’s noise.  
Scroll long enough and your nervous system just gives up.

I wanted something quieter. A way to see the important parts of the world, not whatever gets engagement.

![Pepe staring blankly at 37 browser tabs](insert Pepe meme here)
## The Input: The Next Web News Network
The source of truth for my filter is something called the **Next Web News Network**, a project a friend of mine started. It’s a handcrafted stream of stories about open technology, sovereignty, and how the internet is mutating.

Ironically, this harbinger of the new open web — a user-owned, decentralized internet that could replace the closed, centralized platforms we have now — lives inside Telegram, one of the most closed ecosystems around. Because nothing says “freedom” like putting it behind a walled garden owned by a single company.

But recently, in mercy toward those of us who have transcended Telegram, it added a **public site and API** — finally accessible to the outside world.

That’s where my system taps in.

![pepe](571c050b-d388-4fd6-b5b1-b549ae0d411b.png)
## The Idea: Make the Internet Read for Me

My setup takes the Next Web feed and lets an AI do the mental lifting. It skims every post and decides what deserves attention.

The rules are simple but strict:

- **Focus on tech sovereignty**: open systems, local control, independence.
- **Include positive news**: projects or wins that build a freer web.
- **Include negative news about tech dependency**: surface examples of failure or exploitation in centralized systems.
- **Skip empty doom**: unless it’s critically insightful or exposes a deep flaw worth learning from.
- **Keep everything real**: timestamps, media, and links stay untouched.
- 
Basically, if it’s useless panic, the AI sends it to the digital recycle bin. If it teaches me something, it survives.

![Pepe meditating under a glowing RSS icon](insert Pepe meme here)

---

## 4. How it works (in plain English)

Every hour, my system quietly does its monk routine:
1. **Fetches updates** from the Next Web API.
2. **Ask AI for judgment** — “Is this relevant, positive, or a critical failure worth reading?”
3. **Keep the good stuff** — adds it to my personal RSS feed.
4. **Publish automatically** — I can open it in any RSS app, like it’s 2007 again, and feel retro while staying informed.

Behind the scenes, it remembers what it already processed, respects rate limits, and preserves all the original context from the feed.

![Pepe coding on a ThinkPad at 3AM](insert Pepe meme here)
## 5. Why I Built It
Because I was tired of the internet treating my attention like public property.

Now I get:
- **Peace** — no dopamine traps, no algorithm pulling me back.
- **Focus** — the stories that matter most surface naturally.
- **Control** — I own the filter and the feed.
- **Clarity** — both the wins *and* the failures that teach.

![Pepe sipping coffee, unread count = 0](insert Pepe meme here)

## 6. What It Feels Like
Now my news looks like this:

> **Framework releases open firmware for laptops**  
> *Finally, some progress toward real tech freedom.*

Or sometimes:

> **Cloud platform outage locks users out of their own data**  
> *A harsh reminder why centralization always bites back.*

Instead of:

> **AI billionaire says AI will destroy humanity by 2030**  
> *Cool. Thanks for the existential dread. Very useful.*

![Pepe smirking as RSS feed refreshes](insert Pepe meme here)
## 7. Why It Matters
You don’t need to be technical to see where this is going.  
This is what the next internet might look like: decentralized, personally filtered, free of corporate algorithms.

The Next Web News Network curates the frontier.  
My AI filter personalizes it for meaning.  
Together, they’re a prototype of an internet that serves humans first.

![Enlightened Pepe floating above broken notification icons](insert Pepe meme here)
