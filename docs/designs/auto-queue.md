# The Auto queue

*   **Author:** Sahil Chaddha
*   **Status:** Built in one pull request, after the owner answered the open questions
*   **Date:** 2026-12-27

## The problem

One run of Auto goes at a time in a project. Until now, Run Auto was off on every other document meanwhile, so
a user with nine tax forms had to wait for each run to end before asking for the next.

## What the owner decided (27 December 2026)

| Question | Answer |
|---|---|
| How does a document get into the queue? | By Run Auto on the open document while another run goes. There is no "Run Auto on all", and no button on the rows of the document list |
| After Stop on the running document? | Its run ends, and the next one starts |
| When a run fails, or its model does? | The next one starts. Each document says on its own page what did not run |
| Approve on a document that waits for a second run? | It is off, and says "Waiting for Auto". Taking the document out of the queue turns it on again |

## How it works

*   **Order.** Runs go one after another, in the order they were asked for. Two never go side by side, since the
    model takes several GB of the tab.
*   **Where it shows.** A waiting document says "Waiting for Auto, next" in the document list, then "2nd", "3rd",
    with a cross that takes it out. The band says "Waiting, next" at Auto, and "Waiting for Auto, next" in
    review. Run Auto reads "Take out of queue". While another run goes, Run Auto says on hover which document it
    runs on.
*   **A waiting document can be worked on.** It can be marked by hand, reviewed, removed and have its draft
    discarded. The last two take it out of the queue. Approve and Skip wait, as they do during a run.
*   **Settings are read at the press,** as for a run that starts at once: also those of "Run once with these". A
    change made while the document waits counts from the next press. "Run once with these" is off while it waits.
*   **A second run settles** what the first one found as it starts, not as it is asked for, so what the user
    ticks while it waits is kept ([phased-workbench.md](./phased-workbench.md), section 6).
*   **An approval's hold, and an update of the documents,** hold back the next run. It starts once they end.
*   **A run that can't start** when its turn comes, because the model or the file is gone or the project can't be
    saved, leaves the queue. The message area names the document: "Auto did not run on W-2.pdf." with the
    reason. The next one has its turn.
*   **A press that would be refused is refused as before,** whether or not a run goes: with no model stored it asks
    about the download, and queues nothing until the document can run.
*   **The queue is not remembered.** Closing the project or reloading the page empties it. No run starts by
    itself after a reload, as before ([model-stage.md](./model-stage.md), CUJ 8).
*   **Scans.** A document still being read can't be opened, so it can't be queued. Reading pauses during each
    model stage, and may read on between two runs ([ocr-and-images.md](./ocr-and-images.md), T17).
*   **The focus stays where it is** when a queued run starts. On Stop, the user's next key would end the run.
*   **A screen reader** hears that a document waits, and as a run ends, which document is next.

## Where it lives

The queue is a part of the open Session's state (`engine/core/session/slices/autoQueue.ts`), kept nowhere else.
`effects/detect.ts` starts the first waiting run as a run ends, and asks again at each change of the Session, so
an approval that ends lets it go on. The state changes as a document joins or leaves the queue, never with a
page read. There is no new request and no new stored file.

## Alternatives

*   **"Run Auto on all"**, or a button on each row: offered, and not chosen by the owner.
*   **Keeping the queue over a reload.** Rejected: runs would start by themselves, and a model that crashed the
    tab would crash it again.
*   **Settings read as the run starts.** Rejected: "Run once with these" belongs to one press, and a run that
    starts at once reads them at the press too.
