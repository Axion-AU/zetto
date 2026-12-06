# Unit economics: a voice-first AI language tutor

Ethan's open question: *"I haven't even really worked out the unit economics of building a voice first
ai language tutor."*

This is the worked answer. It does not settle whether Zetto should exist. It settles whether
inference cost is what would stop it.

**Short version: inference is affordable. It is not the constraint. The constraint is that the
product does not exist and nobody has asked for it.**

---

## What the voice path actually costs

**Status note:** the shipped static app uses the browser's own speech recognition and synthesis
behind replaceable provider interfaces (`product/services/`). It makes no paid speech call. The
earlier Gemini Live prototype that these rates were worked for was removed from the working tree;
its history remains in Git. The rates below are the research basis for a possible future provider,
not a current cost.

Verified rates, Gemini 3.8 Live and Gemini 4 Live, paid tier (identical):

| Modality | Per 1M tokens | Per minute |
| --- | --- | --- |
| Audio input | $3.00 | $0.005 |
| Audio output | $12.00 | $0.018 |

Audio bills at **25 tokens per second in both directions**. Output costs four times input.

**The billing detail that decides the model:** the Live API keeps no cache. Every turn re-bills the
entire session so far — all prior user audio and all prior tutor audio — at the audio input rate.
Cost therefore grows with the square of session length, not linearly.

## Modelled cost per session

Assumptions: 35% of wall clock is learner speech, 42% is tutor speech (17% silence and latency), one
turn per minute, AUD/USD 0.66.

| Session | USD | AUD | AUD/min |
| --- | --- | --- | --- |
| 5 min | 0.080 | 0.12 | 0.024 |
| 10 min | 0.247 | 0.37 | 0.037 |
| 20 min | 0.841 | 1.27 | 0.064 |
| 30 min | 1.781 | 2.70 | 0.090 |
| 45 min | 3.841 | 5.82 | 0.129 |
| 60 min | 6.681 | 10.12 | 0.169 |

Cost per minute roughly doubles between a 5-minute session and a 60-minute one, entirely because of
re-billing. A 60-minute lesson costs 84 times what a 5-minute one does per unit of speech.

## Modelled cost per user per month

At a 20-minute session, the realistic shape for language practice:

| Usage | Minutes/mo | Cost/mo |
| --- | --- | --- |
| Light, 3 sessions/week | 260 | A$16.55 |
| Moderate, 5 sessions/week | 433 | A$27.59 |
| Heavy, daily | 600 | A$38.23 |

## The fix that matters more than the price

Rolling the context — summarise and reset every five minutes instead of holding the whole session —
keeps cost linear:

| Session | Naive | With rolling context |
| --- | --- | --- |
| 20 min | A$1.27 | A$0.49 |
| 60 min | A$10.12 | A$1.46 |

Stable at **A$0.024/min** regardless of length. That is a single engineering decision worth more to
the margin than any provider negotiation, and it costs a summarisation call.

## What this means

1. **Inference is not the blocker.** Even with no optimisation, a heavy user costs A$38/month and a
   moderate one A$28. A subscription at A$25–30 with rolling context clears heavy usage comfortably.
   The gross margin question here is ordinary, not existential.
2. **The unmodelled costs are ordinary too.** Supabase is on the free tier at this scale. Push
   notifications, app store fees (15–30%) and support are the real margin consumers, and app store
   fees exceed inference cost.
3. **So the economics do not justify building it.** That is the actual finding, and it cuts the other
   way from where a founder usually hopes. Cheap inference means the difficult question is not "can
   we afford to run this" but "will anyone use it", and that question is currently unanswered by a
   margin wide enough to swallow the entire project.

## What Zetto actually is, established 3 December

**1,636 lines across 13 source files.** Expo / React Native. Seven static routes that now build
(commit `dd0394d`). No tests. One voice hook against the Gemini Live API.

The README describes a voice engine, progression stages, a kanji system and latency tracking. The
dependency tree contains none of the machinery for the first, third or fourth. What exists is a UI
shell with a realtime voice hook attached — consistent with Ethan's assessment that it is an
AI-generated concept rather than the start of an app.

**Do not treat the build fix as progress on the product.** It made an export render. It did not make
a tutor.

## Recommendation

**Do not resume Zetto as a build.** The honest reason is not the cost model — that came out
favourable — but that spending engineering effort on a voice tutor with no evidence of demand is
exactly the failure mode of manufacturing activity to look productive.

**The cheapest real test of demand, in order:**

1. **Does anyone already pay for this?** There is an established paid market for AI conversation
   practice — Speak, Praktika, Talkpal, and Duolingo's own voice features. The question worth
   answering is what their users complain about, not whether the category exists. Public reviews and
   store listings would answer a lot of it for nothing.
2. **The one differentiator the README claims** is that it actually teaches rather than gamifying the
   feeling of learning. That is testable before a line of product code: run the tutoring loop by hand
   over the Live API for five Japanese learners and see whether any of them come back for a second
   session.
3. **Only then** does the kanji and progression work matter, because that is the part that is
   expensive to build correctly and worthless if the loop does not hold.

Until step two has an answer, Zetto is a hypothesis with a cost model attached. That is an
improvement on where it was this morning, and it is still not a business.
