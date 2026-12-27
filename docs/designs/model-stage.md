# The model stage of Auto mode

*   **Author:** Sahil Chaddha
*   **Status:** Approved by the author on 8 December 2026, after three design
    reviews. What changed after each is listed in appendix B
*   **Amended:** 11 December 2026, after the author tested the built phase.
    Appendix C replaces the two reviews of a run, and their two dots, with
    one review. Where it differs from the text before it, appendix C holds.
    19 December 2026, by the owner: Bank account, Date of birth and Phone
    are on by default too (T30)
*   **Date:** 2026-12-08

> **Changed by [auto-queue.md](./auto-queue.md), 27 December 2026 (G14, D50).** Still one run at a time in a
> project, but Auto is not off on the other documents: a press there puts the document in a queue.

> **Changed by [phased-workbench.md](./phased-workbench.md), slice 5 (sections 6 and 7).** Appendix C's one Accept
> and one Close are gone (C2, C3, C5): an approval, or the next run, settles both stages' findings together. Only a
> run going holds back an approval or another run. The panel goes once the run has ended and it has no row and
> no notice, and the document list says only that Auto is running, not that findings wait.
> **And slice 6 (sections 2 and 3).** The findings panel is the one list of values, always there, whose
> headings Pattern and Model say where each stage is. A project can have its own choice of the model and its
> kinds; Settings holds the user's for all projects, as a switch and boxes in place of "Patterns only" and
> "Patterns and the model" (section 13). "Run without the model" switches it off where the choice in force was
> saved.

This is the design for phase 6 of the Implementation Plan
(`docs/Implementation-Plan.md`). It needs one other document to be read:
the phase 4 design, `docs/designs/auto-mode.md`, for the terms it shares with
it.

*   **Where it came from.** A brainstorm, whose brief is the author's working
    file and is not part of the repository. "(D27)" in brackets is the
    number of a decision in that brief, given to show where a rule came from.
    Each rule is restated here, and where the two differ this document takes
    precedence.
*   **Numbers.** G1 to G28 and T1 to T26 are this design's goals and
    decisions. The phase 4 design has its own; they are written "phase 4
    G14".
*   **Measurements.** Every measured number is from a spike, whose two
    reports are `phase-6-research/gliner2-spike.md` and
    `phase-6-research/gliner2-spike-followup.md` on the branch
    `claude/phase-6-ner-spike-80c085`, at commit `aaaf2b3`.
*   **Terms.** A term not in the table below is used as in the phase 4
    design, `docs/designs/auto-mode.md`, "Terms".

--------------------------------------------------------------------------------

## Overview

Auto mode finds personal data in a document and offers it to the user as
findings. Today it has one way of finding: packs of patterns, each pattern
with a check such as a checksum, which find identifiers that have a fixed
shape, such as a tax number or an email address.

This design adds a second way: a named-entity recognition (NER) model, which
reads each page and finds what has no fixed shape. A person's name, an
address and a company name are the main ones. An NER model only labels
pieces of the text it is given; it is not a large language model and writes
nothing. The model is GLiNER2-PII. It runs in the browser, in a worker of its
own, after a download of about 665 MB that the user agrees to once and that
repeats when the model is updated. No page text leaves the browser.

The user still presses one Auto button. The findings panel gains a second
stage. Pattern findings appear first, within seconds. Model findings appear
when the model has read the pages, which takes minutes on a long document.
Each stage is reviewed and accepted on its own.

## Terms

| Term | Meaning |
| --- | --- |
| Pattern stage | Auto mode as phase 4 built it: packs of patterns with checks. The first stage |
| Model stage | The stage this design adds. The second stage |
| Run | One press of Auto on one document. It has a pattern stage and, when the model is in use, a model stage |
| Findings review | The panel in which a stage's findings are ticked, unticked and accepted. Each stage has one |
| Row | One finding as the panel lists it. The spike's reports count model findings in rows |
| Accept | The button that turns a stage's ticked findings into marks and its unticked ones into rejected values |
| Close | The button that ends a stage's review and keeps nothing: no marks are made and no value is rejected. A later run offers the same values again |
| Rejected | A value the user unticked in a review they accepted. A later run in that document offers it again, its row unticked. Until 19 Dec 2026 Auto mode never offered it again there ([auto-mode.md](./auto-mode.md), D18) |
| Key | Phase 4's Key: the form of a value that every way of writing it shares. Case is folded, punctuation at its ends is dropped, and spaces, dots and dashes between two digits are dropped. `123-45-6789` and `123 45 6789` have one key. Made by the existing function `keyOf`, which this design does not change |
| Approval | The user's act that says a document's marks are final. It marks each of the document's values at its other places in the same document and in the project's other documents ("spreading"), and clears the undo history of every document it changes, this one included. It is not the download of the cleaned file |
| Projects folder | Where the projects are kept: a folder the user picked on their computer or, when none is picked, the browser's private file system. `settings.json` and the app's other records sit in it under `.localguard/`. Moving the projects from one place to the other moves `.localguard/` with them |
| Block | A block of text as the PDF reader gives it: a paragraph, a table cell, the text of one form field |
| Notice | The line in the findings panel that says a stage did not read every page, with the pages. Phase 4 built it |
| Label | A word the model is asked to look for, such as `first_name` or `city`. GLiNER2-PII was trained on 42 |
| Kind | What the user sees: a group of labels with one name, one mark type, one threshold and one switch. Person is a kind; `first_name` is one of its labels |
| Threshold | The score, from 0 to 1, a model finding needs before it is shown. Each kind has its own |
| Window | The piece of a page's text the model reads at once: up to 2,048 tokens, the label list included |
| Spec | The one entry in the code that describes the model: its files, its labels, its kinds and their thresholds |
| Adapter | The code that turns a page's text into the model's input and the model's output into spans. It is written for one kind of model |
| Lock | The refusal of a new run and approval on a document while a run is going on it or a review is open. Until 23 Dec 2026 also of hand marking and undo ([mark-during-review.md](./mark-during-review.md)) |
| Strong | A model finding with a score of 0.9 or more |
| Zone | A group of source folders with a rule for which other zones it may import. `.fallowrc.json` holds the rules and `pnpm test` fails on a break |
| Session | The engine's object for one open project. It ends when the project is closed or the page is reloaded |
| HLD | The High-Level Design, `docs/HLD.md`, written before phase 1 |

## The Problem

A file is safe to share only when every piece of personal data in it has been
marked. Auto mode finds identifiers. It does not find names, addresses or
company names, because they have no shape a pattern can match. The first
users, US CPAs and Indian chartered accountants, work with tax forms,
statements and payroll registers, which name the people, the addresses and
the employers they are about. Today the user marks each one by hand.

A model can find names, addresses and company names. What the spike measured,
and how far it goes:

| Measured | Result | Limits |
| --- | --- | --- |
| Names found | 93% | A value counts as found when any row touches it |
| Addresses found | 84% | The same. About a third of whole addresses come back as one row; the rest leave a part for the user |
| Company names found | 86% | At the threshold of 0.6 (T31); 77% at 0.9, the threshold until 20 December 2026 |
| Share of shown rows that are right | About 81% (86% with Company at 0.9) | Worked out from the spike's rows for each kind; the spike did not run this setting as one run |
| Memory in the tab | About 2.5 GB while running, at the window size this design uses; a peak of 2.4 to 2.8 GB while loading | One machine: an Apple M3 Pro with 18 GB. The loading peak was measured with the model stored as one file |

All of it is for the four kinds that were on by default until 19 December
2026 (Person, Address, Company and Tax ID), on 106 synthetic
documents whose forms are densely filled. The thresholds were chosen on the
same documents, so these are not the scores of a separate test set.

One thing this design does not fix: identifiers the packs miss on forms,
because the label sits in another block. On the spike's US forms the packs
found 6 of 90 SSNs, and most of the rest are found by neither stage (Risks).
Pairing a label with a value in another block is a later phase.

What makes it more than adding a detector:

*   The model is slow where patterns are fast: minutes against seconds. The
    user must be able to start on the pattern findings while the model reads.
*   The model is often wrong: about one of its rows in seven.
*   The two stages can find the same value. The user must not be asked about
    it twice, and a decision in one stage must not undo the other.
*   The model is a large file. It has to be downloaded once, checked, kept,
    and loaded into memory only while it is used.
*   Nothing in the engine has two stages today. One document has one run, one
    review, one notice and one set of stored files.

## Goals

**What the model finds**

*   **G1.** One model, GLiNER2-PII (`fastino/gliner2-privacy-filter-PII-multi`
    on the Hugging Face Hub, Apache 2.0 licence), as the second stage of Auto
    mode. It ships as a 649 MB model file and two tokenizer files, 16 MB and a
    few kilobytes (D27, D26).
*   **G2.** On every run the model is asked for all 42 labels it was trained
    on and for one custom label, `company`. What is shown is chosen
    afterwards, so switching a kind off never changes what the model returns
    for another kind (D37, D41).
*   **G3.** Findings are shown by kind. Each kind has a switch. On by default:
    Person, Address, Company, Tax ID, Bank account, Date of birth and Phone.
    Off by default: Government ID, Passport, Driving Licence, Payment card,
    Email, IP address and Account ID. The labels for secrets and for dates
    other than a date of birth are asked and never shown (D39, D62, D72).
    Until 19 December 2026 only the first four were on by default; the owner
    turned on Bank account, Date of birth and Phone after a benchmark of that
    day (T30).
*   **G4.** Each kind has a threshold: Person 0.5, Address 0.5, Company 0.6,
    Tax ID 0.8, Phone 0.6, Account ID 0.7, and 0.9 for the rest (D42, D74,
    T31).
*   **G5.** A model finding is left out when:
    1.  the pattern stage found that value in the document (D46);
    2.  it lies at the same place as a pattern finding, or inside one (D3);
    3.  it lies inside a longer model finding of the same kind, as "John" does
        inside "John Smith" (D61);
    4.  it is a country on its own (D43);
    5.  its value is already marked at that place (phase 4). A rejected value
        is offered, its row unticked ([auto-mode.md](./auto-mode.md), D18; until 19 Dec 2026 it was left
        out).
*   **G6.** Address parts that follow each other are joined into one finding
    (D34).
*   **G7.** A model finding's mark carries the type of its kind. Five types
    are new: Company, Tax ID, Passport, Driving Licence and Account ID (D2,
    D65, D72).
*   **G8.** A model finding with a score of 0.9 or more is shown as strong;
    the others are not (D73).

**The review**

*   **G9.** The findings panel shows the two stages as two dots and the user
    switches between them. The dots meet WCAG 2.2 level AA (D6).
*   **G10.** Each stage has its own Accept. Either may be accepted first. The
    pattern stage can be accepted while the model is still reading, and its
    marks are made at once (D7).
*   **G11.** Findings open ticked in both stages, but for a rejected value's,
    which opens unticked. An unticked finding is rejected at Accept, and a
    later run offers it again, unticked (D8, D28; [auto-mode.md](./auto-mode.md), D18, 19 Dec 2026, which
    replaced "rejected for good").
*   **G12.** One undo removes the marks of a whole run, both stages together
    (D9). In two cases the second Accept makes an undo step of its own and
    the first stage's marks can no longer be undone: a reload between the two
    Accepts, and another document's approval that spreads marks into this one
    between them (section 9).
*   **G13.** While a stage is running on a document, or a stage's review is
    open on it, hand marking, undo and a new run are refused there, and the
    document cannot be approved. The user can stop a stage; what it found
    until then is shown (D10, D47). *Since 2026-12-19, while a review is open,
    undo and redo act on the review's own steps, also while the model reads;
    only the undo of the marks waits ([review-undo.md](./review-undo.md)).
    Since 2026-12-23 hand marking is not refused, and undo takes back marks
    made since the run started too
    ([mark-during-review.md](./mark-during-review.md)).*
*   **G14.** One run at a time in a project. The run keeps going when the user
    opens another document. On every other document the Auto button is dimmed
    and says why. The documents list shows which document has a run going
    (D50).
*   **G15.** A stage that did not read every page says so in the panel, as
    phase 4 does (D12).
*   **G16.** Once a stage has ended, its findings are not lost on a reload.
    The model stage's findings are also saved page by page as it reads, and a
    model stage that a reload interrupts ends with what it had found (D48).

**Settings**

*   **G17.** A setting says what Auto runs: patterns only, or patterns and the
    model. With the switches per kind it is stored in `settings.json`, as
    settings are today: one file for the whole projects folder. Settings are
    read when a run starts; a change during a run does not affect that run
    (D14, D54).

**The model in the engine**

*   **G18.** The model runs in a worker of its own, on WebAssembly only. The
    worker is started and the model loaded when a model stage starts, and the
    worker is ended when the stage ends, which is what gives the memory back
    (D19, D38).
*   **G19.** A page is cut into windows of up to 2,048 tokens at line ends.
    Nothing is carried from one page to the next. A page counts as read when
    every one of its windows has answered. A window whose answer cannot be
    used fails the stage at that page (D29, D49, D64).
*   **G20.** The code around the model (the adapter) is this project's own, on
    plain ONNX Runtime Web. For the one feature used, finding entities, it
    is held to the Python `gliner2` library's own pre- and post-processing:
    the same words, tokens, tensors and word positions on a committed set of
    made-up texts in every test run, and the same findings on the real model
    file when the parity run is made (D18, D33).
*   **G21.** A model finding shows the user exactly the characters its mark
    will remove: its text is read from the page at the finding's position,
    never taken from the model. The map from the model's words to positions
    is checked three ways: by the committed word positions of G20,
    by a test of the loaded model on a fixed text before any page is read,
    and by dropping a finding whose edge falls inside a word (D22).
*   **G22.** The pattern stage's recognizer, worker and tests of them are not
    changed.

**The download**

*   **G23.** The user is asked once. The model then downloads in the background,
    from storage the project controls, is checked piece by piece against
    hashes in the spec, and is kept in the browser. The user's agreement is
    kept in the browser beside the model, not in the projects folder; if the
    browser clears the site's storage it goes with the model, and the user is
    asked again. The user can remove the stored model, and the agreement with
    it, in Settings (D23, D24, D55).
*   **G24.** While the model downloads, the Auto button is disabled and shows
    the progress. A download that fails, or that receives nothing for 60
    seconds, offers to download again and says that the setting "patterns
    only" needs no download (D45, D70).
*   **G25.** The only requests the app makes beyond loading its own files
    are the download of the model's pieces. Each is a `GET` to an address the
    spec lists, with no body, cookie or query. A test fails on any request to
    another address, and on a request for a piece that is not of that form.

**Proof**

*   **G26.** The local preview server and the browser tests send the two
    response headers that let WebAssembly use several processor cores (D68).
*   **G27.** The tools the spike wrote to export the model file and to make
    reference answers are ported into `tools/` to this repository's standards
    (D67).
*   **G28.** Phase 6 is done when (D63):
    *   the browser tests pass with a fake model worker;
    *   the adapter gives the same words, tokens, tensors and word positions
        as the Python library on a committed set of made-up texts, and the
        same findings as it on the real model file in one parity run;
    *   one run of the built app over the 106 synthetic documents is compared
        with the spike's findings and the differences are listed;
    *   the network and leak tests pass.

## Non-Goals

*   **A second model, or a choice of model shown to the user.** A developer
    changes the model by changing the spec (D4).
*   **Labels typed by the user.** When they come, each starts at a threshold
    of 0.9 (D39, D75).
*   **Detection levels, the device check and the level banner** of the HLD:
    three sizes of model chosen by measuring the device, with a banner that
    says which is in use. The setting replaces them (D14).
*   **WebGPU.** A 2,048-token window used 18.7 GB of memory there (D38).
*   **A joined finding for a value that crosses a page break,** and lines
    carried from one page to the next (D51, D64).
*   **Resuming a model stage** that was interrupted or stopped, also as an
    action the user starts. Pressing Auto again offers only what is new, and
    reads every page again (D48).
*   **Running the older model while a newer one downloads.**
*   **Showing, after a review has ended, which pages the model did not
    read.** The notice lasts as long as its review, as in phase 4 (D44).
*   **Hand marking while the model reads.** The lock stays until users ask
    for it to go (author, 8 Dec). *Built since 2026-12-23
    ([mark-during-review.md](./mark-during-review.md)).*
*   **Reading a document before Auto is pressed,** and running Auto when a
    document is added (D57).
*   **Spreading a value within its document when it is marked,** before
    approval. [Issue 111](https://github.com/Sahil333/redactorator/issues/111)
    (D53).
*   **Accepting or rejecting a finding at one place only.**
    [Issue 113](https://github.com/Sahil333/redactorator/issues/113) (D71).
*   **Showing which settings are per project and which are for every
    project.** [Issue 112](https://github.com/Sahil333/redactorator/issues/112)
    (D54).
*   **Reading form layout:** pairing a label with a value in another block,
    joining letters written one to a box.
*   **Running Auto over many documents at once** (D13).
*   **A recall target, a timing or memory report, a second machine to measure
    on, labelled real documents, a diagnostics export** (D31, D52, D63).
*   **A model file that builds to the same bytes every time** (D63). The
    spec pins the hashes of the file that was published.
*   **GLiNER2's other features:** classification, structured extraction,
    relation extraction, label descriptions (D33, D41).
*   **Fine-tuning the model.**
*   **Scanned pages and images** (phase 7).
*   **Choosing the app's hosting provider.**

## Open Questions

*   **The host of the model's files.** In this phase they are served under
    the app's own address, by the local preview server, from a folder outside
    the repository (section 11). A real host is chosen with the app's hosting
    provider. Choosing it means: `base` in the spec, from which the build
    takes the host for the security policy; one CORS header and the two
    thread headers from the host; and the network test for a download from
    another address.
*   **Whether the tokenizer library gives the same tokens as Python** for
    this model. The candidate is named in section 6. The committed parity
    test decides. If it fails, the tokenizer is written here (D66).

## Critical User Journeys (CUJs)

### CUJ 1: The first press of Auto

*Goals: G17, G23, G24.*

*   **Given**: a browser in which the model was never downloaded. The setting
    is "patterns and the model".
*   **When**: the user presses Auto.
*   **Then**: the app asks whether to download the model, gives its size, and
    says that no document leaves the computer. On "Download", the download
    starts in the background, the Auto button is disabled and shows the
    progress, and the user can keep marking by hand. When the download ends
    the button is enabled again. Nothing ran on the document; the user
    presses Auto again. On "Use patterns only", the setting changes to
    "patterns only" and the pattern stage runs.

### CUJ 2: A run with both stages

*Goals: G1, G9, G10, G13.*

*   **Given**: the model is stored. A 30-page document is open with no marks.
*   **When**: the user presses Auto.
*   **Then**: the pattern stage's findings open in the panel within seconds,
    ticked, and the first dot is current. The second dot shows that the model
    is reading and which page it is on. Hand marking is refused on the
    document.

### CUJ 3: Accepting the pattern stage while the model reads

*Goals: G10, G13.*

*   **Given**: CUJ 2, with the model on page 12.
*   **When**: the user unticks two findings and presses Accept on the pattern
    stage.
*   **Then**: the ticked findings become marks at once and the two unticked
    values are rejected. The model keeps reading, and the panel stays open on
    its two dots. Hand marking and undo are still refused until the model
    stage has ended and its review is accepted or closed.

### CUJ 4: Reviewing the model stage

*Goals: G3, G4, G8, G11.*

*   **Given**: the model has read every page.
*   **When**: the user switches to the second dot.
*   **Then**: the panel lists the model's findings, ticked: names, addresses,
    company names and tax IDs, each with its kind. A finding with a score of
    0.9 or more is shown as strong. The user unticks the wrong ones and
    presses Accept; the ticked ones become marks and the unticked values are
    rejected.

### CUJ 5: One undo for the run

*Goals: G12.*

*   **Given**: both stages of a run were accepted, and nothing else changed
    the document since.
*   **When**: the user presses undo and confirms.
*   **Then**: the marks of both stages are removed in one step. The dialog
    gives the count for each stage. The rejected values stay rejected.

### CUJ 6: Stopping the model

*Goals: G13, G15.*

*   **Given**: the model is on page 12 of 30.
*   **When**: the user presses Stop.
*   **Then**: the model stage ends. Its findings from pages 1 to 11 open for
    review, with a notice that the model did not read pages 12 to 30. When
    that review is accepted or closed, hand marking returns.

### CUJ 7: Working on another document during a run

*Goals: G14.*

*   **Given**: the model is reading document A.
*   **When**: the user opens document B.
*   **Then**: the run on A keeps going. B can be marked by hand. B's Auto
    button is dimmed and says that a run is going on another document. The
    documents list marks A as running. When the run ends with a review
    waiting, it marks A as having findings to review.

### CUJ 8: A reload during a run

*Goals: G15, G16.*

*   **Given**: the pattern stage of a run was accepted; the model is on page
    12 of 30.
*   **When**: the user reloads the page and opens the project again.
*   **Then**: the marks of the pattern stage are there. The model stage is
    over: its findings from pages 1 to 11 are open for review, with the
    notice that pages 12 to 30 were not read. No run starts by itself.

### CUJ 9: A value both stages find

*Goals: G5.*

*   **Given**: a W-2 on which the packs find an SSN beside its label, and the
    model finds the same number in a box further down.
*   **When**: the run ends.
*   **Then**: the SSN is one finding, in the pattern stage. The model stage
    does not list it. Unticking anything in the model stage cannot remove it.
    If the user closes the pattern stage's review without accepting it, the
    SSN is marked by neither stage in this run; the next run offers it again.

### CUJ 10: An address in parts

*Goals: G5, G6.*

*   **Given**: a page with "221B Baker Street, London NW1 6XE" on one line,
    and the word "India" alone in a nationality box.
*   **When**: the model stage ends.
*   **Then**: the street, city and postcode are one Address finding. "India"
    is not a finding.

### CUJ 11: A name inside a name

*Goals: G5.*

*   **Given**: a page on which the model finds "John Smith" as a full name,
    and "John" and "Smith" inside it as a first and a last name.
*   **When**: the model stage ends.
*   **Then**: the panel lists "John Smith" once.

### CUJ 12: Patterns only

*Goals: G17.*

*   **Given**: the setting is "patterns only".
*   **When**: the user presses Auto.
*   **Then**: the pattern stage runs as in phase 4. The panel has no second
    dot, nothing is downloaded and no model is loaded.

### CUJ 13: Switching a kind on

*Goals: G3, G4, G17.*

*   **Given**: Email is off, as by default.
*   **When**: the user switches Email on in settings, during a run, and
    presses Auto on the next document.
*   **Then**: the run in progress is not affected. The next run's model stage
    lists email addresses with a score of 0.9 or more that the packs did not
    find. (Until 19 December 2026 this journey switched on Phone, then off by
    default; T30.)

### CUJ 14: A download that fails

*Goals: G24.*

*   **Given**: the download is under way and the connection drops, or stays
    open and delivers nothing for 60 seconds.
*   **When**: the download fails.
*   **Then**: the Auto button says that the download failed. Pressing it
    offers to download again, and says that the setting "patterns only" runs
    Auto without the model. Pieces already checked are not fetched again.

### CUJ 15: A model that does not load right

*Goals: G21, G23.*

*   **Given**: a stored piece of the model has changed on disk, or the
    runtime gives wrong numbers on this machine.
*   **When**: a model stage starts and the model is tested on its fixed text.
*   **Then**: the test fails and the model stage ends as failed, with a
    message that the model could not be used on this computer and that names
    the setting "patterns only". The pattern stage's findings are untouched.
    No model finding is shown. The stored pieces are then checked against
    their hashes. A piece that is wrong is deleted and downloaded again
    without a question, and the Auto button shows that download. If every
    piece is right, the stored file is not at fault, and nothing more
    happens.

### CUJ 16: Approving during a run

*Goals: G13.*

*   **Given**: a document whose model stage is still running, or whose review
    is open.
*   **When**: the user tries to approve the document.
*   **Then**: approval is refused, with a sentence that says why and what to
    do: accept or close the review, or stop the run.

### CUJ 17: A maintainer changes the model

*Goals: G1, G20, G23.*

*   **Given**: a new export of the same kind of model, with its own file and
    hashes.
*   **When**: a maintainer changes the spec: the files, and if needed the
    labels and thresholds.
*   **Then**: the adapter's tests are run again against the Python library
    with the new file. No other code changes. A user's browser downloads the
    new file without being asked again, with Auto disabled while about 665 MB
    arrive, and deletes the old one once the new one has passed its checks.
    A model stage's review made with the old model stays as it is.

### CUJ 18: A machine that cannot hold the model

*Goals: G15, G16, G18.*

*   **Given**: a machine with too little free memory for the model.
*   **When**: the user presses Auto and the model starts to load.
*   **Then**: the pattern stage's findings are already saved, because the
    model loads only after the pattern stage has ended. The tab crashes. When
    the user opens the project again, the pattern stage's review is there. The
    model stage's notice says that the model stopped before it read a page,
    that the machine may have too little memory if this happens each time, and
    that the setting "patterns only" runs Auto without the model. The notice
    stays until the user dismisses it or runs Auto again. If the runtime
    reports that it cannot start, without a crash, the stage fails as in CUJ
    15.

### CUJ 19: Removing the model

*Goals: G23.*

*   **Given**: the model is stored, and no run is going.
*   **When**: the user chooses "Remove the model" in Settings and confirms.
*   **Then**: the stored pieces and the agreement are deleted, and about
    665 MB is free again. The setting does not change. With "patterns and the
    model" still chosen, the next press of Auto asks about the download, as
    in CUJ 1.

## Technical Plan (Architecture)

### 1. The shape

Two workers are added and none is replaced. The pattern stage keeps its
worker. The model gets a worker of its own, and so does the download.

What exists today, in one line each: the **core** (`engine/core`) runs on the
main thread and holds a **root state** for the whole app and a **Session**
for the open project. Inside the Session, the **gate** decides which commands
are refused, the **detection effect** runs a run, the **findings effect**
keeps each review and its stored files, and **history** is the undo stack.
The core talks to its workers through typed messages, a "protocol", one zone
each. The PDF worker (not drawn) prepares, reads and writes PDFs and is not
changed.

```text
app (main thread)
  AutoControls · FindingsPanel (two dots) · SettingsPanel · Explorer
        │ Engine (engine/api)
        ▼
engine/core (main thread)
  root state ─ model: checking | absent | downloading | ready | failed  ← new
  Session
    gate ─ lock while a stage runs or a review is open              ← changed
    detection effect ─ one run: pattern stage, then model stage     ← changed
    findings effect ─ a review per document and stage               ← changed
    history ─ one undo step for a run                               ← changed
        │                     │                        │
        │ detect-protocol     │ model-protocol (new)   │ fetch-protocol (new)
        ▼                     ▼                        ▼
  detection worker      model worker (new)       download worker (new)
  engine/detect         engine/detect-model      engine/fetch
  packs, unchanged      adapter → guards →       fetch a piece → hash → store
                        rules → hits
                              │ reads                   │ writes
                              ▼                         ▼
                        browser private file system: models/<hash>/<piece>
                                                        ▲
                                             the model's pieces, from our storage
```

*   **The download worker is the only code that makes an outside request.** It
    is never sent a page, a finding or a setting, and its zone may not import
    the zone that defines them (section 11).
*   **The model worker makes no outside request.** It reads the model's
    pieces from the browser's private file system. The ONNX Runtime files it
    loads come from the app's own address, like every other script.
*   **The model worker lives for one model stage.** It is started when the
    stage starts and ended when the stage ends, however it ends.

### 2. A run with two stages

A run is one press of Auto on one document, with one run id, as today. With
the setting "patterns and the model" and the model stored, it has two stages,
one after the other.

```text
Auto pressed
  ├─ pattern stage: pages 1..N through the detection worker (seconds)
  │     └─ ends → its review opens (first dot) and its files are saved
  ├─ model stage: the model worker is started, loads and tests the model,
  │  then reads pages 1..N (minutes)
  │     ├─ each page's hits are saved when they arrive
  │     └─ ends (finished, stopped or failed) → its review opens (second dot)
  └─ run over when the model stage has ended
```

*   **The pattern stage's recognizer and worker are phase 4's.** Its review
    opens when it ends, which is before the model stage has read a page.
*   **The model stage starts only after the pattern stage has ended.** The
    core then knows every value the pattern stage found before the first
    model hit arrives.
*   **The model worker is started only when the files are on disk.** Stored
    files are written through a queue. Before it starts the worker, the core
    waits until the pattern stage's files and the model stage's first hits
    file have been written, with the existing call that resolves when every
    queued write has landed. The pattern stage's review therefore survives a
    crash while the model loads (CUJ 18).
*   **A stage's review opens when that stage ends,** as in phase 4. While the
    model reads, the second dot shows progress and has no rows.
*   **Stop** stops the stage that is running. Stopping the pattern stage ends
    the run, and no model stage starts. Stopping the model stage ends its
    worker and opens its review on the pages read.
*   **A stage that fails** ends the same way as one that is stopped, with its
    code. A pattern stage that fails ends the run. A model stage that fails
    before it reads a page leaves a notice and no review. The pattern stage's
    review is not touched by anything the model stage does.
*   **Whether a press runs at all,** and with which stages, depends on the
    setting and on the model's state. Section 13 has the one table.

### 3. The model spec

One file, `engine/model/modelSpec.ts`, in the `model` zone so that the core,
the model worker and the app can read it. It holds data only.

| Field | What it holds |
| --- | --- |
| `id`, `revision` | The model's name and the revision of the authors' weights it was exported from |
| `adapter` | The name of the adapter that runs it: `"gliner2"` |
| `base` | The address the pieces are fetched from. In this phase a path under the app's own address |
| `files` | For the model file and each tokenizer file: its name, its size, the SHA-256 of the whole file, and its pieces in order, each with its size and SHA-256. A piece is at most 8 MB |
| `labels` | The 43 labels asked, in the order they are asked: the 42 trained ones and `company` |
| `kinds` | The table of section 4: for each kind its id, its name for the user, its labels, its mark type, its threshold and whether it is on by default |
| `join` | The kind whose neighbouring parts are joined (Address), and the labels that are shown only when joined (`country`) |
| `strongFrom` | 0.9 |
| `windowTokens` | 2,048, the label list included |
| `selfTest` | A made-up text and the spans the adapter must return for it, with their labels and positions |
| `stallSeconds` | 60: how long a piece may receive nothing before the download fails |

*   **What changing the model means.** A new export that the same adapter can
    run is a change to this file and nothing else, followed by the adapter's
    tests against Python with the new file. A model of another kind needs a
    new adapter.
*   **A custom label** is one more entry in `labels` and one more kind. Labels
    a user types are not in this phase; when they come they are kinds from
    settings, each with a threshold of 0.9.
*   **The whole-file hash names the folder** the pieces are stored in. It is
    not checked on download; each piece's hash is.

### 4. Kinds, labels and mark types

| Kind | Labels | Mark type | On by default | Threshold |
| --- | --- | --- | --- | ---: |
| Person | `person`, `full_name`, `first_name`, `middle_name`, `last_name` | `person` | yes | 0.5 |
| Address | `address`, `street_address`, `city`, `state_or_region`, `postal_code`, `country` | `address` | yes | 0.5 |
| Company | `company` | `company`, new | yes | 0.6 (T31) |
| Tax ID | `tax_id`, `tax_number` | `tax-id`, new | yes | 0.8 |
| Government ID | `government_id`, `national_id_number` | `government-id` | no | 0.9 |
| Passport | `passport_number` | `passport`, new | no | 0.9 |
| Driving Licence | `drivers_license_number`, `license_number` | `driving-licence`, new | no | 0.9 |
| Bank account | `bank_account`, `account_number`, `iban`, `routing_number` | `financial-account` | yes (T30) | 0.9 |
| Payment card | `payment_card`, `card_number`, `card_expiry`, `card_cvv` | `payment-card` | no | 0.9 |
| Date of birth | `date_of_birth` | `date-of-birth` | yes (T30) | 0.9 |
| Email | `email` | `email` | no | 0.9 |
| Phone | `phone_number` | `phone` | yes (T30) | 0.6 |
| IP address | `ip_address` | `ip-address` | no | 0.9 |
| Account ID | `username`, `account_id`, `sensitive_account_id` | `account-id`, new | no | 0.7 |

Asked and never shown: `password`, `secret`, `api_key`, `access_token`,
`recovery_code`, `sensitive_date`, `document_date`, `expiration_date`,
`transaction_date`.

*   **A kind's id** is the mark type's id in the third column. It is what
    `settings.json` stores for a switch and what the `load` message carries.
*   **`license_number`** belongs to Driving Licence: the model does not say
    what kind of licence it found (author, 8 Dec).
*   **The five new mark types** are added to the general types of
    `dataset/ground-truth.schema.json`, after the existing ones, so no
    existing type changes its place in the order. Each gets a code for the
    stand-in text that the Pseudonymise mode writes in place of a value,
    such as `PERSON_1`.
*   **A model finding's type is general by design** (D2): the model says "tax
    id", not which one. A pattern finding keeps its specific name, such as
    SSN.

### 5. Inside the model worker

The worker's entry file is the only file that imports ONNX Runtime Web and
opens stored files. Everything else in its zone is plain functions.

**Loading,** on the `load` message, in this order. Each step that fails ends
the stage with its code.

1.  **Start the runtime** with a probe: a graph of a few hundred bytes that
    is built into the worker. A session is made from it, run once, and its
    answer checked. This shows, before 649 MB are read, that the runtime
    starts under the security policy and with its threads. Code:
    `runtime-failed`.
2.  **Open the model's pieces** and read them straight into one buffer per
    file, allocated once at the file's size, so that at most one piece is
    held beside it. Joining pieces that were all read first would hold the
    model twice. A missing piece, or a missing marker (the empty file that
    says all of a file's pieces are stored, section 11), is `model-missing`;
    a piece of the wrong size is `model-damaged`.
3.  **Make the session** from the model file, and the tokenizer from its
    files. Code: `runtime-failed`.
4.  **The self-test.** Code: `self-test-failed`.

**Reading a page:**

```text
page characters (as the pattern worker gets them)
   │ text view: the page as one string, each position mapped to a character index
   ▼
adapter: the page's string in; spans out (label, score, start, end in that string)
   │ spans mapped back to character indexes of the page
   │ guards
   │ rules, in this order:
   │      a. keep the kinds that are switched on
   │      b. cut each kind at its threshold
   │      c. drop a span inside a longer span of the same kind
   │      d. join neighbouring address parts
   │      e. drop a country that is not joined
   │      f. mark a span strong at 0.9 or more
   ▼
hits: page, start, end, text read from the page, the kind's mark type
```

**The text view.** A page's characters become one string through the existing
`textView`, which already maps each position of the string to an index in the
page's characters.

**The adapter** has one function: a page's string in; spans out, each with its
label, its score, and its start and end as positions in that same string. It
cuts the string into windows itself, because how many tokens a piece of text
costs is known only to the model's own word splitter, tokenizer and prompt
(T15). It knows nothing of pages' character indexes, kinds or thresholds. It
returns every span that scores at least 0.5, the lowest threshold any kind
has. Section 6 describes the one adapter.

**A window that cannot be used.** When the runtime fails on a window, or any
score in its answer is not a number, the adapter fails, and the stage fails
at that page with `inference-failed`. The pages before it keep their hits
(author, 8 Dec).

**Guards.** A span is dropped, and counted, when:

*   its start or end splits a word of the page: the character before the
    edge and the character after it are both letters or digits. The adapter
    then cut a word where the page has none to cut;
*   it holds no letter or digit.

**The rules** are one function, in the order shown. The spike ran its rules
in four other orders and the counts did not change. One difference remains:
in the spike the pattern filter ran before the join, and here it runs after
it, in the core. The third parity tier shows whether that changes a row
(section 14).

*   **c, the nested-row rule:** of two spans of one kind where one lies inside
    the other, the longer stays.
*   **d, the address join:** spans of the Address kind that follow each other
    inside one block of text, with nothing but spaces, commas or one line end
    between them, become one span from the first's start to the last's end.
    Its score is the highest of its parts and its rule is `address`. A block
    is the reader's: in a page's stored characters a line ends with one
    line-end character and a block with two.
*   **e, the country rule:** a `country` span that no join took in is dropped.

**The hit.** A span becomes an ordinary `Hit`: the page, the start and end as
character indexes, the text read from the page with the existing `rangeText`
(never the model's own text), the kind's mark type as its identifier, the
model label as its rule, and `"model:<spec id>"` as its recognizer.

**Its evidence.** Phase 4 gives every hit evidence with a kind (a checksum, a
label, a list, a model) and a level: `checked`, `labelled` or `format`,
strongest first. The panel lists rows in that order. Phase 4 left it to a
model's recognizer to map its score into those levels. This design maps it
so (T7): `labelled` when the span is strong, `format` when it is not, with
the existing kind `"model"`. For a model hit `labelled` therefore means a
score of 0.9 or more, not that a label was found beside the value, and the
row says "strong match", never phase 4's sentence about a label. The order
of rows and the stored format of a hit then need no change. A hit keeps its
label and not its score.

**The self-test** runs the adapter alone on the spec's made-up text and
compares its spans with the spec's. It does not go through the rules, so it
does not depend on which kinds the user has switched on. Each expected span
must come back with its label at its exact position. Only spans that scored
0.8 or more when the text was made are expected, so a small difference in
arithmetic between one thread and four is not expected to flip one; spans that
were not expected are ignored. The text is short and holds a ligature, an
accented name and one name in an Indian script. The tool that makes the
reference answers (section 14) makes the expected spans from the Python
library on the published file.

**What the worker does not do.** Leaving out a value the pattern stage found,
a finding at the place of a pattern finding, and a value already marked
(G5's rules 1, 2 and 5), and starting a rejected value's row unticked, is the
resolver's work in the core (section
8). The worker never learns what the pattern stage found.

### 6. The GLiNER2 adapter

Ported from `gliner2` 2.2.0, the entity path only. Its contract: a page's
string in, spans out, each the span the Python library gives for the same
text in the same windows.

The steps of one call:

1.  **Cut the page into windows.** The string is cut at line ends. Whole
    lines are packed into a window until the next line would pass 2,048
    tokens, counted by steps 3 to 5 and with the label list included. A line
    longer than a window is cut at a space; a line with no space is cut at
    the token limit. Windows never overlap and never span two pages.
2.  For each window: end the text with a sentence mark, as the library does,
    and remember that it was added.
3.  Split the text into words, with a splitter written to match Python's
    `\w`, which JavaScript's `\w` does not.
4.  Build the prompt: the 43 labels in the library's layout, then the words.
5.  Tokenize each word on its own, with the model's `tokenizer.json`. A
    word's place in the model is its first token.
6.  Build the input tensors and run the one graph.
7.  Apply the count gate: when the model says a label has no entity, that
    label returns nothing.
8.  Turn scores into probabilities and keep the spans at or above the floor.
9.  Map each span from words back to positions in the string, counted in
    UTF-16 units; the library counts code points.
10. Remove overlapping spans per label, by the library's rule: highest score
    first.

Not ported: merging across windows (ours do not overlap), label descriptions,
classification, structured and relation extraction, training.

*   **The tokenizer** is a library used for step 5 alone. The candidate is
    `@huggingface/tokenizers` 0.2.0: it has no dependencies, takes the parsed
    `tokenizer.json` and `tokenizer_config.json` as arguments, and makes no
    request. Its own notes say its translated patterns may differ slightly
    from Python's. It is kept only if the committed parity test of section 14
    shows Python's tokens on every text; if not, the tokenizer is written
    here. `tokenizer_config.json` is a small third file in the spec.
*   **The runtime** is ONNX Runtime Web 1.31.1 on WebAssembly, imported
    through the package's WebAssembly-only entry, so that no WebGPU code is
    built in. The thread count is left at the runtime's own default: the
    smaller of four and half the machine's cores, rounded up, when the page
    is cross-origin isolated, and one when it is not. Its `.wasm` file and
    loader are built into the app and served from the app's address; the
    path is set in the worker, so the runtime never looks for them elsewhere.

### 7. The model protocol and the clients

A new zone, `engine/model-protocol`, with its own messages and parser. It may
import `model` only, like `detect-protocol`.

| Message | Direction | Carries |
| --- | --- | --- |
| `load` | core → worker | The run number; the ids of the kinds that are switched on |
| `ready` | worker → core | The run number; the spec's id; the number of threads |
| `page` | core → worker | The run number; the page index; the page's characters as strings, as the pattern protocol sends them |
| `hits` | worker → core | The run number; the page index; the hits; how many spans the guards dropped |
| `failed` | worker → core | The run number; a code: `model-missing`, `model-damaged`, `runtime-failed`, `self-test-failed`, `inference-failed`; the number of threads, when the runtime had started |

*   **The spec is not sent.** The worker imports it, as the core does; both
    are built from the same file.
*   **Shared with the pattern protocol:** the `Hit` and its parser, and the
    run number's type. Both move into the `model` zone, and
    `detect-protocol` exports them again under their present names, so no
    file under `engine/detect/` changes.

**The clients.** Today's `detectionClient` holds a loop: send a page, wait for
its answer, check it, send the next. That loop moves into one function,
`pageLoop`, in `engine/core/detect-client`. It does not listen to a worker.
It is handed each reply by the client that owns the worker, and it decides
what to send next; it checks that every hit is on the page asked and inside
it. Each client keeps what differs between them: it owns the worker and the
one listener on it, sends `load` and waits for `ready`, drops a reply whose
run number is not the current run's, and tells a worker that never answered
from one that died. `detectionClient` keeps its worker between runs, as now.
A new `modelClient` has the same one call as `detectionClient` (start, load,
read these pages, report each page) and ends its worker when the stage ends.
A fix to the loop, such as the bounds check on a hit, is then made once.

A worker that cannot be started, dies, or sends a reply that cannot be read
ends the stage with phase 4's codes for those cases, `detector-not-started`
and `detector-failed`. A `failed` reply ends it with the reply's own code.

`modelClient` belongs to the Session, like `detectionClient`: a closing
Session stops it, which ends its worker.

### 8. The stage in the engine

**A type,** `Stage = "patterns" | "model"`, in `engine/model/detection.ts`.

**State.** The run and the review of a document are keyed by stage where
today they are one per document.

| Part | Today | After |
| --- | --- | --- |
| Run | Idle, or running with a page | Running also names its stage. One run in a project, as today |
| Notice | One per document | One per document and stage |
| Review | One open review per document | One per document and stage |
| What the app is given for a document | `findings`, `notice`, and which commands it `can` send | `reviews` and `notices` by stage; `can.confirm`, `can.close` and `can.dismiss` by stage; `can.run` with the reason when it is false |

**Commands.** Every findings command of the engine's interface gains the
stage: `setTicked`, `setAllTicked`, `choose`, `setEdges`, `confirm`, `close`
and `dismissNotice`. `detection.run` and `detection.stop` do not: a run has
one stage running at a time.

**The resolver** is the existing step that turns a stage's hits into
findings, one per value. It gains one input, `owned`: the keys of the values
the pattern stage found in this document in this run, and their places.
Resolving the model stage's hits leaves out every hit whose key is in
`owned`, and every hit at the same place as a pattern hit or inside one. The
pattern stage resolves as it does today. This is G5's rules 1 and 2, and it
is why a model-stage untick can never remove a pattern row: the model stage
never has a row for a value the pattern stage found. The value's other
places in the document are marked at approval, as any repeat is today
(author, 8 Dec).

**Where `owned` comes from.** When the model stage starts, the run's pattern
hits are known. Their keys and places are written into the model stage's own
hits file, once. The model stage's review is then worked out from its own file
alone, before or after the pattern stage's Accept, and after a reload. The
pattern stage's files keep the life cycle they have today.

**`owned` does not change afterwards.** If the user closes the pattern
stage's review without accepting it, the model stage still leaves those
values out. Both stages are one run in one panel, and the user saw the value
there and closed on it; the next run offers it again (author, 8 Dec).

**Stored files,** in the reader folder as today:

| File | Stage | Change |
| --- | --- | --- |
| `findings/<doc>.hits.json`, `.state.json`, `.run.json` | patterns | None. Same names, formats and versions |
| `findings/<doc>.model.hits.json` | model | New. The run's id; the spec's id; the pattern stage's keys and places; the pages read so far; the hits so far; how the stage ended, once it has. Rewritten after each page |
| `findings/<doc>.model.state.json` | model | New. The same shape as the pattern stage's state file |
| `findings/<doc>.model.run.json` | model | New. What the pattern stage's run file holds, for a model stage: the run's id; how it ended and its code; the spec's id; the threads; the pages; the pages not read; hits per label; how many spans the guards dropped. No text from the document |

*   **The run file is kept** when a review is accepted or closed, as the
    pattern stage's is. Nothing shows it to the user. It is the record a
    maintainer reads.
*   **Saved as they arrive.** After each page's answer the model hits file is
    written again with that page added. On the spike's dense forms a page
    gave about seven shown rows; a 300-page document is then a file of a few
    hundred kilobytes. No limit on pages is enforced.
*   **A reload during the model stage.** When a project opens and a model
    hits file has no ending, the stage was interrupted. It is given the
    ending "stopped" then, and its run file is written, so this happens
    once. Its review opens with the notice for the pages not read. If it
    lists no page, there is no review, and the notice says the model stopped
    before it read a page (CUJ 18). No run starts.
*   **A closing Session** during the model stage does the same: the file is
    already on disk.
*   **When a stored model review can no longer be used,** it is dropped with
    a notice, by the mechanism phase 4 has for the pattern stage's review:
    after a reader change, when the document is prepared again, and when a
    page's text changes.
*   **A change of model does not drop a stored review** (author, 8 Dec). A
    stored finding holds its page, its positions, the text read there and its
    type. None of these depends on the model, and phase 4's check that a
    finding's text still reads at its place guards the positions. The run
    file keeps the id of the spec the review was made with.

**A rejection belongs to the document, not to a stage.** A value unticked in
either stage is offered again in that document by either stage, its row
unticked ([auto-mode.md](./auto-mode.md), D18, 19 Dec 2026). Until then it was not offered again by either
stage, as in phase 4, and one case was accepted (Risks): the model finds a
value the packs of this run do not, under the wrong kind; the user unticks
it; a later run with other packs, which could have found it, did not offer
it. Now that run offers it, unticked, under the kind its stage finds.

**The gate.** Two rules change in `engine/core/session/gate.ts`:

*   hand marking, undo and a new run are refused on a document while a run is
    going on it, as well as while a review is open on it (today: only while a
    review is open);
*   approval is refused on a document while a run is going on it or any
    stage's review is open on it (today: only while a run is going; with a
    review open it proceeds after a warning).

*Since 2026-12-23 the first rule holds for a new run alone: hand marking is
taken, and undo stops at the start of the run
([mark-during-review.md](./mark-during-review.md), sections 1 and 3).*

Approving another document, whose values spread into this one, proceeds as
today. The gate also refuses a run for the model's state (section 13), so
what it reads gains the root's model state.

### 9. One undo for a run

Today each Accept that makes marks pushes one snapshot onto the document's
undo stack, with a tag that holds its counts.

*   The tag gains the run's id and holds counts per stage.
*   When an Accept lands and the top step of the stack carries the same run
    id, no snapshot is pushed. The step keeps its snapshot, from before the
    run's first Accept, and its tag gains the second stage's counts.
*   Otherwise the Accept pushes a step, as today.

So one undo after both Accepts restores the document to before the run. Redo
puts both stages' marks back. The undo dialog shows the counts of each stage.

In two cases one undo does not cover the run:

*   **After a reload** between the two Accepts the stack is empty, as it is
    after any reload. The second Accept pushes its own step, and the first
    stage's marks can no longer be undone.
*   **After another document's approval spread marks into this one,** which
    clears this document's stack today, the same holds.

In both the undo dialog names only the stage its step holds, so the user sees
what one undo will remove. Rejected values are not part of a snapshot and are
not undone, as today.

### 10. Settings

`Settings` in `engine/model/project.ts` gains two fields, each read with a
default when it is absent, so a `settings.json` written before this phase
still opens. `settings.json` is one file for the whole projects folder, not
one per project.

| Field | Values | Default |
| --- | --- | --- |
| `auto` | `"patterns"`, `"patterns-and-model"` | `"patterns-and-model"` |
| `kinds` | For each kind the user has switched, by kind id: on or off. A kind not listed follows the spec | none listed |

*   **Read when a run starts.** The detection effect reads `auto` and `kinds`
    once, when Auto is pressed, and sends the kinds that are on in `load`.
    Nothing reads them again during the run.
*   **Declining the download,** with the button "Use patterns only", sets
    `auto` to `"patterns"`, and that press runs the pattern stage (author,
    8 Dec).
*   **No kind switched on.** With "patterns and the model" and no kind on,
    a run has the pattern stage alone, and needs no model: it is not
    refused for the model's state, asks nothing and starts no download
    (T27).
*   **The settings the app may change** widen to `auto` and `kinds`.
*   **The agreement to the download is not a setting.** It is kept in the
    browser's private storage, beside the model (section 11), as the empty
    file `models/agreed`. A projects folder opened in another browser then
    carries no agreement with it.

### 11. The download

**State,** at the engine root, beside the PDF worker's status, so it outlives
a project:

| From | When | To |
| --- | --- | --- |
| `checking` | The download worker answers: every piece is stored | `ready` |
| `checking` | It answers: not stored | `absent`, with whether the user has agreed |
| `absent` | The user agrees; or the user had agreed and the setting asks for the model | `downloading`, with bytes done and bytes in all |
| `downloading` | Every piece is stored and checked | `ready` |
| `downloading` | A fetch fails or stalls, a hash is wrong, or a write fails | `failed`, with its code |
| `failed` | The user chooses "Download again" | `downloading` |
| `ready` | A check of the stored pieces finds one missing or wrong | `absent` |
| any but `downloading` | The user removes the model | `absent`, not agreed |

At start-up the state is `checking` until the download worker has answered.
Asking for the status creates nothing in storage.

**The user is asked once (D55).** Whenever the state is `absent`, the user
has agreed before and the setting is "patterns and the model", the download
starts by itself, with no question: at start-up, once the stored settings
have been read; after a new model file has replaced the old one in the spec;
after a stored piece was found missing or wrong; and when the user changes
the setting back to "patterns and the model".

**One stored object per piece (T12).** Each file is published as its pieces,
one object each, at `<base>/<file's hash>/<piece number>`. The download
worker, zone `engine/fetch`, protocol zone `engine/fetch-protocol`, does this
for each piece of each file, one after another:

1.  skip the piece if it is already stored;
2.  fetch it with a plain `GET`, with no credentials and no referrer;
3.  hash it; a wrong hash fails the download with `hash-mismatch`;
4.  write it as a file of its own, through the app's existing store, which
    writes a file whole or not at all;
5.  report the bytes done.

When every piece is stored it writes a marker and reports `ready`.

*   **Where:** the browser's private file system, at
    `models/<file's hash>/<piece number>`, with the marker and the agreement
    beside them under `models/`. `models` is added to the names a project's
    folder may not take. The projects list already leaves out a folder that
    holds no project. It must never sit
    under `.localguard/`, which moving the projects to another folder
    removes.
*   **The store and the hash are the app's own.** The helpers that open the
    private file system and write a file whole (`privateStore`,
    `folderStore`, `writeWhole`) move, unedited, into a new zone,
    `browser-store`, which may import only `storage` and is the one zone
    besides `host-browser` and the workers' entry files that uses the
    browser's own interfaces. The existing `sha256` moves into `storage`.
    Neither zone holds a type of a page, a finding or a setting. The
    download worker and the model worker both use them, so neither writes
    its own (T21).
*   **What the worker knows.** It reads `model-files.json`, a small file the
    build makes from the spec: the base address, the stall time and, for
    each piece, its name, size, hash and stored path. The spec is the
    source; this file is its copy for the one worker that may not import the
    spec's zone. The core never fetches anything.
*   **Continuing.** A download that is interrupted, by a lost connection or a
    closed tab, starts again at the first piece not stored.
*   **A stall.** A piece that receives no bytes for 60 seconds fails the
    download with `fetch-failed` (T16). This is a limit on a connection, not
    on a run; a run still has none. The time is a value in the spec, so a
    test can use a short one. There is no automatic retry: "download again"
    continues from the pieces stored.
*   **An older model's pieces** are every folder under `models/` other than
    the current files'. They are deleted once the new marker is written.
*   **Two tabs** that download at once write the same pieces with the same
    bytes, each whole or not at all, so neither damages the other.
*   **Keeping it.** When the user agrees, the app asks the browser to keep
    the site's storage, as it already does when projects are kept in the
    browser.
*   **Removing it.** "Remove the model" in Settings deletes everything under
    `models/`, the agreement included, and sets the state to `absent`, not
    agreed. While a model stage is running or the model is downloading the
    button is disabled, and the engine refuses the command (T23).
*   **Licences.** The model is published by its authors under the Apache 2.0
    licence, and its base encoder, mDeBERTa-v3, under the MIT licence; slice
    E1 confirms both from the model cards. The licence texts and the
    authors' notice are published beside the pieces and committed beside
    the tokenizer files.
*   **Codes:** `fetch-failed` (with the HTTP status when there is one),
    `hash-mismatch`, `storage-full`, `storage-failed`.

**Checking the stored pieces again.** The download worker has a third
request: hash every stored piece. The core sends it when a model stage ends
with `model-missing`, `model-damaged` or `self-test-failed`. A piece that is
missing or wrong is deleted with the marker, the state goes to `absent`, and
the download starts again by itself for those pieces only. When every piece
is right the state stays `ready`: the fault is not in the file, and
downloading again would not help (CUJ 15). The core then does not ask again
until the app is reloaded, so a machine on which the self-test always fails
does not hash 665 MB at every press.

**The address and the security policy.**

*   In this phase `base` is `/models/` under the app's own address. The
    preview server serves that path from a folder outside the repository
    (section 14), and the policy stays `connect-src 'self'`.
*   When a host is chosen, `base` becomes its address. The build adds that
    one host to `connect-src`, taken from the spec. The host must answer the
    app's address with an `Access-Control-Allow-Origin` header; with plain
    `GET`s and no credentials nothing else is needed of it.
*   The preview server also sends `Cross-Origin-Opener-Policy: same-origin`
    and `Cross-Origin-Embedder-Policy: require-corp`, so the runtime can use
    threads. Everything the app loads is from its own address, which this
    form allows; the slice S0 confirms it.
*   Until a host is chosen, a build served from anywhere but the preview
    server has no model to download.

### 12. Failures

| What happens | Code | What the user sees | Not read | The run file keeps |
| --- | --- | --- | --- | --- |
| The download fails, stalls for 60 seconds, or a piece cannot be written | `fetch-failed`, `storage-failed` | The Auto button says the download failed; a press offers to download again and names "patterns only" | no run was made | nothing |
| A piece's hash is wrong | `hash-mismatch` | The same | no run was made | nothing |
| The disk is full | `storage-full` | The button says the download failed for lack of space, and how much is needed | no run was made | nothing |
| A stored piece is missing or the wrong size when a stage starts | `model-missing`, `model-damaged` | The model stage fails with a message that the stored model was incomplete or damaged. The pieces are checked and the wrong ones downloaded again, without a question; the Auto button shows that download | every page | the code |
| The model worker cannot be started | `detector-not-started` | The model stage fails with the message of a runtime that cannot start | every page | the code |
| The runtime cannot start | `runtime-failed` | The model stage fails with a message that names "patterns only" | every page | the code |
| The self-test fails | `self-test-failed` | The model stage fails with a message that the model could not be used on this computer, which names "patterns only". The pieces are checked once; a wrong one is downloaded again | every page | the code |
| A window's answer cannot be used | `inference-failed` | The model stage ends at that page. Its review opens on the pages before, with the notice for the rest | that page and those after | the code, the pages |
| The model worker dies, or sends a reply that cannot be read | `detector-failed` | The same | the page it was on and those after | the code, the pages |
| The tab crashes, for lack of memory or otherwise, or is closed | none | Chrome shows its crash page. When the user opens the project again: the pattern stage's review, and the model stage's notice of CUJ 18 or its review on the pages saved | the pages not saved | written on reopening, as "stopped" |
| The user presses Stop | none | The review opens on the pages read, with the notice | the pages not read | "stopped", the pages |
| Threads are not available | none | Nothing; the stage is slower | none | the number of threads |

A notice is the phase 4 notice, one per stage. It goes when its review is
accepted or closed. A notice with no review stays until the user dismisses
it or the next run on the document starts, as in phase 4 (D44). A runtime
that cannot start leaves the model's state `ready`, and so does a failed
self-test when every stored piece checks out: the next run tries again.

### 13. The app

**What a press of Auto does.** The engine decides from the setting and the
model's state; the app shows it.

| Setting | Model's state | The button | A press |
| --- | --- | --- | --- |
| Patterns only | any | Auto | Runs the pattern stage alone |
| Patterns and the model | `ready` | Auto | Runs both stages |
| Patterns and the model | `checking` | Auto, disabled | none |
| Patterns and the model | `absent`, not agreed | Auto | Opens the download question. Nothing runs, unless the user answers "Use patterns only" |
| Patterns and the model | `downloading` | Disabled; "Downloading 43%" as text on a progress bar | none |
| Patterns and the model | `failed` | "Download failed" | Offers to download again, and names "patterns only" |

In the engine, `detection.run` is refused with `model-checking`,
`model-absent`, `model-downloading` or `model-failed` in the last four rows.
With the state `absent` and the user agreed, the download has already
started, so the state is `downloading`.

On a document itself, whatever the rows above say:

| The document | The button | A press |
| --- | --- | --- |
| A run is going on it | Stop | Stops the stage |
| A run is going on another document | Auto, dimmed | none |
| A review is open on it and no run is going | Auto, dimmed | none |

**The parts of the app:**

*   **`FindingsPanel`.** It is shown while any stage's review is open, or
    while a run that has a model stage is going on the document, so it stays
    when the pattern stage has been accepted and the model still reads. A
    run of the pattern stage alone shows no panel until its review opens, as
    in phase 4. Two dots under the list. The panel
    never switches stage by itself; a stage becoming ready is announced as a
    status message. Each stage has its own heading line, its own "all
    findings" box and its own Accept and Close.
*   **The dots.** Each is a button with a click area of at least 24 pixels.
    The current one is told by shape, not only by colour.

    | A stage is | Its dot | Its name, as read out |
    | --- | --- | --- |
    | Waiting for the stage before it | Hollow | "Model findings: waiting" |
    | Running | Hollow, with the page as text beside it | "Model findings: reading page 12 of 30" |
    | Open for review | Filled, with the count | "Model findings: 14 to review" |
    | Accepted or closed in this run | A tick | "Pattern findings: accepted" |
    | Ended with nothing to review | A dash | "Model findings: nothing found", or its notice |

*   **`FindingRow`.** A model row says "found by the model", and "strong
    match" when it is. Its type control says that the type can be changed
    in place of unticking the row.
*   **`SettingsPanel`.** A new section: what Auto runs, and a switch per kind
    in the order of section 4, with a line that a switch takes effect at the
    next run.
*   **`Explorer`** (the documents list). A mark on the document that has a
    run going, and on one with a review waiting, each with a text name.
*   **Why a control is disabled** (T25). Nothing is added to the top bar:
    its controls must not move when a run starts, which an existing test
    checks. Each control the lock or the model's state disables (hand
    marking, undo, Approve, Auto) has its sentence as its description, which
    a screen reader reads. The same sentence shows as one visible line in
    the message area, where phase 4 shows "Searching page 3 of 30"; that
    progress line now names the stage. The app works the sentence out from
    the control and the document's detection state.
*   **Settings.** "Remove the model", with its size, under the section's
    switches (CUJ 19).
*   **Dialogs.** The download question; the undo dialog with counts per
    stage. Every sentence is in the Detailed Implementation Plan below,
    section P4, "Wording".

### 14. Proof

*   **A fake model worker** in the browser tests, like the existing fake
    detection worker: a script that answers the model protocol with prepared
    hits. The two-stage review, the lock, the undo, Stop, a reload mid-run,
    the notices and the settings are tested against it. No model file is
    needed.
*   **The real runtime, in every test run.** One browser test starts the
    built model worker itself, with nothing stored, and sends it `load`. The
    answer must be `failed` with `model-missing`, not `runtime-failed`, and
    must carry the runtime's thread count for the machine (the smaller of
    four and half its cores, rounded up): the probe of section 5 ran first,
    so the runtime started in a module worker, under the preview server's
    security policy and the two headers, with its threads. This is slice
    S0's proof and it stays as a test.
*   **The fakes under the new header.** With the embedder header on the
    page, a worker script must carry it too. The tests' replacement worker
    scripts are served with it.
*   **A fake download** in the browser tests: a test replaces
    `model-files.json` with one that names a few small pieces it serves
    itself. The real download worker fetches, hashes and stores them. A wrong
    hash, a cut connection, a stall and a second start are tested this way.
*   **Parity, three tiers:**
    1.  *Words, tokens, tensors and positions,* in every test run. A
        committed JSON file, made by the ported reference tool from made-up
        texts, holds what the Python library gives for each: the words, each
        word's start and end in UTF-16 units, the tokens and the tensors. A
        unit test runs the adapter's steps 2 to 6 and the position map of
        step 9 on the same texts and compares exactly. The model's
        `tokenizer.json` (16 MB) and `tokenizer_config.json` are committed
        beside it, so the test needs nothing outside the repository (T17).
    2.  *The graph and the decoding,* on demand. The same committed file also
        holds the spans the Python library's own pre- and post-processing
        gives for each text, run on Python ONNX Runtime with the published
        649 MB file. A second unit test runs the whole adapter on ONNX
        Runtime Web under Node, with the model file from the data folder,
        and compares: the same label, start and end; a score within 0.01. A
        reference span within 0.02 of the floor of 0.5 is left out on both
        sides. The text longer than a window is left out of this tier: the
        library reads it as one input and the adapter cuts it into windows,
        so their spans cannot match. Its words, positions, tokens and
        tensors are compared in the first tier (owner, 9 December). The test runs only when the variable `PARITY` is set, which
        `pnpm parity` does, so `pnpm test` never loads the model.
    3.  *The whole pipeline,* on demand. The built app over the 106 synthetic
        documents, with the real download and the real worker; its model
        findings compared with the spike's stored rows after the same rules.
        Two rows match when their document, page, mark type, start and end
        are equal. Every other row is listed: only in the app, only in the
        spike, or the same place with another range or type. This run also
        shows whether applying the pattern filter after the join, as this
        design does, differs from the spike's order.
*   **The data folder** holds what the repository must not: the exported
    model file and its published pieces, the 106 filled documents and the
    spike's stored rows. Its path is the variable `REDACTORATOR_DATA`, by
    default `~/redactorator-data/phase-6`. The preview server serves `/models/`
    from `models/published/` inside it. The model's pieces are made by the
    ported export tool; the documents and rows by the spike's tools on its
    branch, at the commit named at the top.
*   **The network test.** With a download: every request for a piece is a
    `GET` to an address `model-files.json` lists, with no body, cookie or
    query, and no request goes to any other address. With a model run and no
    download: no request for a piece and none outside the app's address. In
    this phase the pieces are under the app's own address, so a download from
    another address, and the header it needs, is tested when a host is
    chosen; until then the security policy refuses such a request, which the
    existing test of "another origin" already shows.
*   **A leak test** for marks the model made: a fake model's hit on a planted
    name is accepted, the cleaned file is saved, and the outside checker in
    `tests/oracle/` confirms the name is gone.

### 15. Decisions made in this design

| # | Decision | By |
| --- | --- | --- |
| T1 | The model has a protocol of its own, in a zone of its own; the page loop is one function both clients call | author, 8 Dec |
| T2 | A download worker of its own, never sent a page | author, 8 Dec |
| T3 | The model's files are kept in the browser's private file system, at a path that contains the file's hash, with a marker | author, 8 Dec |
| T4 | The second Accept of a run joins the first one's undo step | author, 8 Dec |
| T5 | The model stage starts after the pattern stage has ended. Its worker is started when the stage starts (the first draft started it at the press) | author, 8 Dec, after the review |
| T6 | The pattern stage's keys and places are copied into the model stage's hits file when the model stage starts, and do not change afterwards | this design; confirmed by author, 8 Dec |
| T7 | A strong model hit carries the evidence level `labelled`, the others `format` | this design |
| T8 | The adapter returns spans at a floor of 0.5; the rules run in the worker's shared code, in one fixed order | this design |
| T9 | Pieces are fetched one after another | this design; kept by author over D24 |
| T10 | The spec lives in the `model` zone and is built into the core and the model worker. The download worker reads a copy the build makes | this design (Claude's proposal, in a section the author approved), changed after the first review |
| T11 | A stored piece found missing or wrong is downloaded again without a question, once the user has agreed (D55) | author, 8 Dec |
| T12 | The model is published and stored as one object per piece, fetched with a plain `GET` | author, 8 Dec, after the review |
| T13 | The agreement to the download is kept in the browser's private storage, not in `settings.json` | author, 8 Dec, after the review |
| T14 | The files are served under the app's own address in this phase; the spec holds one base address | author, 8 Dec, after the review |
| T15 | Cutting a page into windows is the adapter's work | author, 8 Dec, after the review |
| T16 | A piece that receives nothing for 60 seconds fails the download. A failed download's message names "patterns only" | author, 8 Dec, after the review |
| T17 | The model's tokenizer files are committed for the parity test | author, 8 Dec, after the review |
| T18 | The model stage's run file is written and kept, as the pattern stage's is, and never shown | author, 8 Dec, after the review |
| T19 | Unit tests are added for the model worker's code, which no browser test can reach | author, 8 Dec, after the review |
| T20 | The worker starts the runtime with a built-in probe before it reads the model; the self-test compares the adapter's own spans | this design, after the first review |
| T21 | The app's storage helpers move into a new browser-only zone, `browser-store`, and its SHA-256 into `storage`; both new workers use them | author, 8 Dec, after the second and third reviews |
| T22 | A stored model review is kept when the model changes | author, 8 Dec, after the second review |
| T23 | "Remove the model" in Settings deletes the stored pieces and the agreement | author, 8 Dec, after the second review |
| T24 | The pieces are read straight into one buffer at load; the model worker starts only after the pattern stage's files are written | this design, after the second review |
| T25 | Why a control is disabled is its description for a screen reader and its hover text; nothing is shown in the message area, and nothing is added to the top bar | owner, 11 Dec, after testing (first decided by the author, 8 Dec, after the third review, with a line in the message area) |
| T26 | A slice's file table is the expected list, not a limit: a slice changes another file when `pnpm test` needs it and names it in its pull request | author, 8 Dec, after the third review |
| T27 | With "patterns and the model" chosen and no kind switched on, a press of Auto runs the pattern stage alone: no model stage, no model worker, no dots. The section "Auto" says so in one line while no kind is on. A press in that state, with no model stored, does not ask about the download and downloads nothing, and the download does not start by itself, since such a run cannot use the model | author, 10 Dec, during slice S7 (option c). The last sentence is a reading by the planning session, not the author's |
| T28 | "Remove the model" while the model downloads has a sentence of its own. During a run that has a model stage it keeps "The model is in use…". While nothing is stored it is disabled with no sentence | author, 10 Dec, during slice S7 |
| T29 | The download question is two sentences, and "Run without the model" sits at the left end of its row of buttons, with no line under it; that later versions download by themselves is said in Settings. During a run the message area shows no progress and no "Model findings are ready": the Auto button's line and the dots show progress, and a visually hidden live region tells a screen reader when a run starts, when a stage's findings are ready and when the run ends. The undo dialog has one line, the counts summed over the stages its step holds. The Patterns settings sit inside the section Auto, which is the second of two tabs | owner, 11 Dec, after testing |
| T30 | Bank account, Date of birth and Phone are on by default, besides Person, Address, Company and Tax ID. Their thresholds and the labels asked do not change, and development and production have the same defaults. With each kind on, either stage found, of the values planted: Date of birth 95% against 36% for the patterns alone, Phone 94% against 60%, Bank account 63% against 56% (`runs/ssn-benchmark-2026-12-19/report.md` in the phase 6 data folder, section 4). The parity run (TP 14) still compares only the first four, the kinds its rows file covers: it switches those on and every other kind off | owner, 19 Dec |
| T31 | Company's threshold is 0.6, not 0.9. On a real resume the model scored four past employers 0.82, 0.65, 0.59 and 0.46, so none was shown at 0.9; on the spike's 106 documents employers score about 0.95, and they hold no resume. On those 106, Company at 0.6 finds 86% of company names where 0.9 found 77%, and 64% of its rows are right against 88%; with the four kinds of the parity run, 81% of rows are right against 86% (`runs/company-thresholds-2026-12-20/` in the phase 6 data folder). On 24 synthetic resumes, reported apart, 0.6 gives precision 0.53 and recall 0.88 against 0.91 and 0.74 at 0.9; a resume opens with about five wrong Company values ticked, mostly tool and cloud names such as AWS, Azure and Redis, and its side project (`runs/resume-company-2026-12-20/`). The owner chose 0.6 knowing this. The parity run's rows file is made with 0.6 | owner, 20 Dec |

"This design" in the last column is a choice Claude proposed in a section
the author then approved. Four more were proposals until the author
confirmed them on 8 December:
declining the download sets "patterns only" and runs the patterns;
`license_number` belongs to Driving Licence; the other places of a value the
pattern stage found are marked at approval; a window whose answer cannot be
used fails the stage at that page.

**Where this design differs from the brief,** and the author kept the design
(8 Dec):

| Brief | This design |
| --- | --- |
| D24: several chunks fetched at once | T9: one after another |
| D17: the run's pattern hits are kept until both stages have ended | T6: their keys and places are copied into the model stage's file; the pattern stage's files go when its review is accepted or closed, as today |
| D22: a check that each span's text matches the page | The text is read from the page and no span is compared with it at run time. The word positions are checked on the committed texts, the self-test checks them on the loaded model, and a guard drops a span whose edge falls inside a word |
| D63: words, tokens and spans compared on a committed set | Words, tokens, tensors and positions in every test run; spans on demand, with the real file |
| The kind switch applies in the core, and a stored hit keeps its score | The worker applies the switch; a hit keeps its label and not its score. A stored review is not changed by a later switch (D54) |
| The first slice measures the time per window | It measures no time (D63 asks for none) |
| Settings are handed to the worker with the spec | The worker imports the spec; `load` carries the kinds that are on |

**The phase 4 rules this design replaces.** Each is a rule of
`docs/designs/auto-mode.md`, which gets a note at its top pointing here.

| Phase 4 | This design |
| --- | --- |
| Phase 4 G14: approving a document whose review is open shows a warning and proceeds | Approval is refused while a run is going or any stage's review is open (G13) |
| A document is locked only while its review is open; a run alone locks nothing | Hand marking, undo and a new run are also refused while a run is going (G13) |
| Phase 4 G9: the findings are confirmed together | Each stage is accepted on its own (G10) |
| Phase 4 G15: a mark made from a finding carries the specific identifier's name | Holds for pattern findings. A model finding carries the general type of its kind (G7) |
| Phase 4 G22: every value Auto mode finds is a finding of its own | Holds for pattern findings. A model finding inside a longer one of its kind is left out, and address parts are joined (G5, G6) |
| No threshold and no score scale | A model finding has a threshold per kind. Its score is still mapped into phase 4's evidence levels (G4, section 5) |
| A run's hits are written when the run ends | The model stage's hits are written after each page (G16) |
| One review, one notice and one set of stored files per document | One of each per document and stage (section 8) |

## Alternatives Considered

Each was weighed in the brainstorm, in the four choices put to the author
while this design was drafted (T1 to T4), or in the design review of
8 December. A decision the author made and later reversed is listed with what
replaced it. The bracket that ends each reason is the decision it rests on.

### The model and what it finds

#### 1. Choose the model from its authors' reported scores

*   **Pros**: No measuring of our own.
*   **Cons**: The same model scored twice as high on one model card as on
    another. None was measured on forms, or on Indian names.
*   **Reason for Rejection**: Rejected by author: the model was measured on
    our own synthetic documents and in Chrome before it was chosen. (D27)

#### 2. Measure more models before building

*   **Pros**: The author's own rule for dropping GLiNER2 (a model of similar
    size with a better score) would have been tested.
*   **Cons**: Each further model costs a measuring round, and for use in the
    app an adapter of its own.
*   **Reason for Rejection**: Rejected by author: build on GLiNER2-PII's
    results, accepting that the drop rule was never tested. The measuring
    harness stays on the spike's branch, so a second model can be scored
    later. (D27)

#### 3. The full-precision file, or the half-precision file

*   **Pros**: Full precision (1,225 MB) is the reference. Half precision
    (613 MB) is smaller.
*   **Cons**: Full precision held 3.4 GB in the tab on WebAssembly. Half
    precision gave wrong answers on WebGPU, and the cause was not found.
*   **Reason for Rejection**: Rejected by author in favour of the 649 MB
    file, which
    stores only the word-embedding table at 8 bits: right on WebGPU and on
    WebAssembly, as fast as full precision, about 2.0 GB in the tab while it
    runs on WebAssembly. (D26)

#### 4. WebGPU, alone or beside WebAssembly

*   **Pros**: About four times faster than four WebAssembly threads at
    512-token windows.
*   **Cons**: A 2,048-token window used 18.7 GB. The cause is in our exported
    graph and the runtime; our own fix takes it to about 10 GB, against 2.5 GB
    on WebAssembly. Two backends with two window sizes give two machines
    different findings for one document.
*   **Reason for Rejection**: Rejected by author: WebAssembly only, one
    behaviour on every machine. (D38)

#### 5. Windows of 512 tokens, the size the model was trained at

*   **Pros**: Within what the model was trained on.
*   **Cons**: Lower precision: 59% of rows true against 71% at 2,048 tokens,
    with recall within two points. More windows a page, each paying for the
    label list again.
*   **Reason for Rejection**: Rejected by author: windows up to 2,048 tokens,
    for the precision, accepting that this is past the length the model was
    trained at. (D29)

#### 6. Ask the model only for the labels that are switched on

*   **Pros**: Faster: fewer labels to read in every window. A switch that is
    off costs nothing.
*   **Cons**: The labels asked alongside change a kind's precision. With 9
    labels person rows were 60% true; with 42, 80%. Each set of switches
    would be a configuration of its own, and switching one kind off would
    change another kind's findings.
*   **Reason for Rejection**: Decided by author, then reversed by author on
    seeing those figures: always ask for all labels, show the kinds that are
    on. (D37)

#### 7. The model looks only for what patterns cannot find

*   **Pros**: No overlap between the stages.
*   **Cons**: The packs miss most identifiers on US forms, where the label is
    in another block. The model finds some of them.
*   **Reason for Rejection**: Decided by author on 4 December, then replaced:
    every kind the model supports has a switch, and a value the pattern stage
    found is not offered again. (D1, D46)

#### 8. A model finding typed as the specific identifier

*   **Pros**: Phase 4's rule that a finding's mark carries a specific name
    would hold for both stages. A model span that passes a pack's check could
    be offered as that identifier, at a lower threshold.
*   **Cons**: The model says "tax id", not which one. The check for an SSN is
    weak, so most of the gain would come from the number's shape.
*   **Reason for Rejection**: Rejected by author: a model finding carries the
    general type the model proposes. (D2, D56)

#### 9. One threshold for every kind, or thresholds that also go below 0.5

*   **Pros**: One number is one thing to explain and to tune. Lower
    thresholds for kinds that are mostly right find more: person recall
    0.96 at 0.2 against 0.93 at 0.5.
*   **Cons**: One number leaves company rows 59% true. Lower thresholds add
    rows: 14.6 a page against 11.9.
*   **Reason for Rejection**: Rejected by author: a threshold per kind, only
    ever raised above 0.5. (D40, D42)

#### 10. Three bands of evidence strength

*   **Pros**: A finer signal for the reader.
*   **Cons**: The scores do not support it. Nearly all the signal is at one
    point, 0.9; below it the share of rows that are true does not rise
    steadily with the score.
*   **Reason for Rejection**: Decided by author, then replaced on the
    measurement: two bands, cut at 0.9. (D73)

#### 11. Organisation asked as `organization`, or with a description

*   **Pros**: A description can tell the model what is meant.
*   **Cons**: Measured: `company` alone was 59% true, `organization` 43%,
    and no description raised precision; `company` with a description was
    55% true. A description costs 23 to 58 tokens of every window.
*   **Reason for Rejection**: Rejected by author: `company`, no description.
    (D41)

#### 12. Labels typed by the user, in this phase

*   **Pros**: A user could look for kinds we did not think of.
*   **Cons**: Each such label is untrained and unmeasured. Of the untrained
    labels the spike tried, amounts were 78% true, job titles 17% and the
    rest worse. Its rows would open ticked.
*   **Reason for Rejection**: Rejected by author for this phase. When they
    come, each starts at a threshold of 0.9. (D39, D75)

#### 13. Show a country on its own, and every name fragment

*   **Pros**: Nothing the model found is hidden.
*   **Cons**: 8% of country rows were true. More than half the person rows
    were a first or last name lying inside a full name already listed.
*   **Reason for Rejection**: Rejected by author: a country is shown only when
    joined to another address part, and a row inside a longer row of the same
    kind is left out. Measured: the nested-row rule left every planted value
    with a row; the country rule cost two points of address recall (0.86 to
    0.84) and raised the share of address rows that are true from 74% to 88%.
    (D43, D61)

#### 14. Leave addresses as the parts the model returns

*   **Pros**: No rule of our own after the model.
*   **Cons**: 2% of whole addresses were one row. With parts as rows, a city
    is a row of its own.
*   **Reason for Rejection**: Rejected by author: neighbouring parts are
    joined, which takes it to 33%. The author judged the join not to be a
    hand-written structure rule, since it works on the model's own output
    inside one block. (D34, D58)

### The review

#### 15. One list, with model rows joining the pattern rows as they arrive

*   **Pros**: One list to read.
*   **Cons**: The same document would give a different review on a fast and a
    slow machine; a pattern's evidence and a model's score are not on one
    scale.
*   **Reason for Rejection**: Rejected by author in phase 4
    (`docs/designs/auto-mode.md`, Alternatives Considered), and not reopened.

#### 16. One Accept when both stages are done

*   **Pros**: Phase 4's rule; one undo follows without any work.
*   **Cons**: The pattern findings could not become marks until the model had
    read the whole document, minutes later.
*   **Reason for Rejection**: Rejected by author: an Accept per stage, in
    either order. (D7)

#### 17. An undo per stage

*   **Pros**: A user could take back one stage and keep the other.
*   **Cons**: Undo is a stack of whole-document snapshots; taking back the
    earlier stage alone would need a second kind of undo beside it.
*   **Reason for Rejection**: Decided by author, then replaced: one undo for
    the run. (D9)

#### 18. Two undo steps that share a run tag and are undone together

*   **Pros**: Each stage stays a step, so undoing one alone could be added
    later.
*   **Cons**: Undo and redo each gain a loop, and the dialog has to add up
    counts across steps.
*   **Reason for Rejection**: Rejected by author: the second Accept joins the
    first one's step. (T4)

#### 19. Model rows unticked by default

*   **Pros**: A wrong row is not marked by a user who does not read it.
*   **Cons**: An unticked row is rejected for good at Accept (until 19 Dec
    2026; now a later run offers it again, unticked). With rows unticked by
    default, a row the user never read would be rejected like one they judged
    wrong.
*   **Reason for Rejection**: Decided by author on 4 December, then replaced:
    ticked in both stages, so an untick is always the user's own act. (D8, D28)

#### 20. Unticked rows dropped and offered again on the next run

*   **Pros**: Nothing is lost by accepting without reading.
*   **Cons**: Every wrong row comes back on every run.
*   **Reason for Rejection**: Rejected by author: rejected for good, as in
    phase 4. (D8) On 19 Dec 2026 the owner chose to offer them again, unticked
    rather than ticked, so a row the user unticked stays unticked ([auto-mode.md](./auto-mode.md), D18).

#### 21. No lock while the model reads

*   **Pros**: The user could mark by hand during the minutes the model takes.
*   **Cons**: A hand mark between the two Accepts makes the run two undo
    steps where the user was promised one. Marks made while the model reads
    change what its review offers when it opens. The gate gains states to
    test: marking allowed during one stage's run and not the other's.
*   **Reason for Rejection**: Rejected by author: the lock stays, and the user
    stops a stage to get hand marking back. Asked again in the first design
    review: kept, until users ask for it to go. (D10, D47)
*   **Taken up on 2026-12-23** ([mark-during-review.md](./mark-during-review.md)):
    the lock no longer refuses hand marking. A run has had one Accept, and so
    one undo step, since appendix C; that design says what a hand mark does to
    the rows and to undo.

#### 22. Two labelled tabs for the stages

*   **Pros**: Each stage's name, count and state in words.
*   **Cons**: Two tabs with a name, a count and a state each take a line of
    the panel that the list of findings would otherwise have.
*   **Reason for Rejection**: Rejected by author: two dots, built to meet
    WCAG 2.2 level AA through their names, click area and shape. (D6)

#### 23. A lasting record on each document of what the model read

*   **Pros**: A document the model read only in part, or not at all, would
    say so after its review is accepted and after a reload. Both reviews
    asked for it.
*   **Cons**: Something new to show in the document and at approval, and to
    keep right when the user marks those pages by hand afterwards. The
    product has no users yet to say whether they need it.
*   **Reason for Rejection**: Rejected by author, and again when the design
    review proposed showing the stored run file: the model stage warns as the
    pattern stage does, in the panel, for as long as its review lasts.
    (D44, T18)

#### 24. Patterns only while the model downloads

*   **Pros**: Auto is usable during the download.
*   **Cons**: Documents run then would have had no model stage, with nothing
    on them to say so.
*   **Reason for Rejection**: Decided by author on 5 December, then replaced:
    Auto is disabled while the model downloads. (D45)

#### 25. A run slot per stage, or a queue

*   **Pros**: Patterns could run on one document while the model reads
    another.
*   **Cons**: One Auto button and one progress line cannot show two runs; a
    queue is new machinery, and what a queued stage becomes on a reload has
    to be defined.
*   **Reason for Rejection**: Decided by author on 5 December, then replaced:
    one run at a time in a project. (D50)

#### 26. Approval while a review is open

*   **Pros**: Phase 4's behaviour: a warning, then it proceeds.
*   **Cons**: An approval between the two Accepts clears the document's undo
    history, as every approval does, so the run could no longer be undone.
*   **Reason for Rejection**: Rejected by author: no approval while a run is
    going or a review is open. (D47)

### The engine

#### 27. One protocol for both workers, widened; or one generic protocol

*   **Pros**: One message family and one client; the generic form types each
    stage's payload exactly.
*   **Cons**: Widening puts "packs or model" branches into the pattern stage's
    parser and client. The generic form rewrites working phase 4 code first.
*   **Reason for Rejection**: Rejected by author: a second protocol in a zone
    of its own, with the page loop shared. (T1)

#### 28. An adapter per family of model, a port for the runtime, an asynchronous recognizer

*   **Pros**: A second kind of model would plug in.
*   **Cons**: Built before any second model exists. "Label-prompted model" is
    not one family; an adapter is in practice for one kind of model, such as
    GLiNER2.
*   **Reason for Rejection**: Withdrawn after the first review of the brief,
    as layers built before a second model exists. One adapter, for the model
    chosen. (D4)

#### 29. A JavaScript library for the model's whole pre- and post-processing

*   **Pros**: Less code of our own.
*   **Cons**: None covers GLiNER2. The one for GLiNER v1 pins an older runtime
    than the one measured.
*   **Reason for Rejection**: Rejected by author: the code is the project's own.
    A library is used for the tokenizer alone, if it gives Python's tokens.
    (D18, D66)

#### 30. The model kept loaded for the life of the tab, or of the project

*   **Pros**: One load.
*   **Cons**: About 2 GB held while nothing uses it. Measured: memory comes
    back only when the worker is ended, and a load takes one to two seconds.
*   **Reason for Rejection**: Rejected by author: loaded per run, the worker
    ended with the run. (D19)

#### 31. Lines carried from the page before, and a joined row across a page break

*   **Pros**: A value that starts on one page and ends on the next would be
    one finding.
*   **Cons**: Carrying 0, 3 or 10 lines moved the scores by at most two
    points (measured with 52 labels and 512-token windows, not the settled
    configuration); a third of the carried lines were footers; the model never
    returned a span across the break. The joined row would change the hit,
    the stored format, a finding's place, the resolver, edge moves, Accept
    and the panel.
*   **Reason for Rejection**: Decided by author on 5 and 8 December, then
    reversed on the second review: no carried lines, no joined row. (D51, D64)

#### 32. Resuming an interrupted model stage

*   **Pros**: A reload would not cost the pages not yet read.
*   **Cons**: Phase 4 says no run starts by itself. A machine that cannot
    hold the model would crash again on every reload.
*   **Reason for Rejection**: Decided by author, then replaced: the findings
    are saved as they arrive, and an interrupted stage is not resumed. (D48)

#### 33. The pattern stage's hits kept on disk until both stages end

*   **Pros**: The model stage's review reads the pattern stage's own file.
*   **Cons**: The pattern stage's Accept deletes its files today; keeping
    them needs a new "accepted, kept" state and a reload that does not reopen
    the review.
*   **Reason for Rejection**: This design copies the pattern stage's keys and
    places into the model stage's own file when it starts. The pattern
    stage's files keep their life cycle. (T6)

#### 34. Spread a value within its document when it is marked

*   **Pros**: The review would show every place a value will be removed.
*   **Cons**: Every mark becomes work for the PDF worker and needs its own
    undo rule. With ticked model rows, each wrong one would be spread at
    once.
*   **Reason for Rejection**: Decided by author on 5 December, then taken out
    of this phase: GitHub issue 111. (D53)

### The download

#### 35. The download as part of a run

*   **Pros**: One press does everything.
*   **Cons**: The run would count as running for the whole download: the
    document locked, and Auto refused on every other document.
*   **Reason for Rejection**: Withdrawn after the first review. The download
    is a job of the engine, outside any run. (D23)

#### 36. Serve the model from a public host such as the Hugging Face Hub

*   **Pros**: No bandwidth to pay for.
*   **Cons**: The Hub serves from several hosts, each of which the security
    policy would have to name and which the Hub can change; a
    third party can remove the file; whether it honours `Range` requests from
    a browser is not documented.
*   **Reason for Rejection**: Accepted by author on 5 December, then replaced
    on 8 December: our own storage behind a delivery network. (D24)

#### 37. The download on the main thread, or in a service worker

*   **Pros**: The main thread needs no new worker. A service worker matches
    the HLD and could add the thread headers later.
*   **Cons**: The main thread holds page text, and can only write a file
    through a temporary copy. A service worker sees every request the app
    makes and has its own install and update life cycle.
*   **Reason for Rejection**: Rejected by author: a download worker of its
    own. (T2)

#### 38. The model kept in the browser's cache store, or in the user's projects folder

*   **Pros**: The cache store is made for responses. The projects folder
    survives clearing the browser's data and can be carried to another
    computer.
*   **Cons**: The cache store would be a second kind of storage beside the
    one the app already writes through, with its own way to list and delete.
    The projects folder needs its permission granted in each session, and a
    synced folder would upload the file.
*   **Reason for Rejection**: Rejected by author: the browser's private file
    system, through the store helpers the app already has. (T3)

#### 39. Several pieces fetched at once

*   **Pros**: A faster download on a good connection.
*   **Cons**: No download speed has been measured. Pieces in flight hold
    memory, and a wrong hash has to cancel the others.
*   **Reason for Rejection**: Kept by author over the brief's "several at
    once": one after another. Each piece is a file of its own, so fetching
    several at once is a later change inside the download worker. (T9)

#### 40. Ask again before a new model file, or after the browser evicts the file

*   **Pros**: The user knows of every large download.
*   **Cons**: A question each time the model changes.
*   **Reason for Rejection**: Rejected by author: asked once. The agreement
    covers a later model file. If the browser clears the site's storage, the
    agreement goes with the model and the user is asked again. (D55)

### Measuring and proof

#### 41. Wait for labelled real documents, or measure accuracy in the browser

*   **Pros**: Real documents are what users hold. Measuring in the browser
    measures the code that ships.
*   **Cons**: No labelled real documents exist. Measuring in the browser needs
    the adapter written before the model is chosen.
*   **Reason for Rejection**: Rejected by author: accuracy on a synthetic set
    with the authors' own library; the shipped code is compared with that
    library by the parity tests, the first in every test run and the others
    on demand. (D18, D63)

#### 42. A recall target, a timing report or a second machine as conditions for "done"

*   **Pros**: A firmer finish line.
*   **Cons**: One machine is available. The thresholds were chosen on the
    only set there is.
*   **Reason for Rejection**: Rejected by author: the reduced "done" of goal
    G28. (D31, D63)

#### 43. Copy the spike's tools into the repository as they are

*   **Pros**: No rework.
*   **Cons**: They were written to measure once, not to this repository's
    standards.
*   **Reason for Rejection**: Rejected by author: ported, so that they meet
    the repository's rules for tools and can be run again for a new model.
    (D67)

### Weighed in the design review (8 December)

#### 44. One file fetched with `Range` requests and written in place

*   **Pros**: One object to publish. The first draft of this design.
*   **Cons**: It needs a host that honours `Range`, and a fallback for one
    that does not; a file of progress; a way to write at a place in a file
    that does not copy the whole file each time; and two tabs can write the
    same file at once.
*   **Reason for Rejection**: Rejected by author: one object per piece, each
    stored as a file of its own (T12).

#### 45. The model worker started when Auto is pressed

*   **Pros**: The load overlaps the pattern stage and saves about 1.5
    seconds. The first draft of this design.
*   **Cons**: The load's peak of 2.4 to 2.8 GB then falls inside the pattern
    stage, whose findings are saved only when it ends. On a machine that
    cannot hold the model a crash loses both stages and leaves nothing on
    disk to say why.
*   **Reason for Rejection**: Rejected by author: the worker starts when the
    model stage starts (T5).

#### 46. The agreement to the download kept in `settings.json`

*   **Pros**: One place for everything the user chose.
*   **Cons**: The file belongs to the projects folder, which the user can
    carry to another browser or computer. The download would start there
    unasked.
*   **Reason for Rejection**: Rejected by author: kept in the browser's
    private storage, beside the model (T13).

#### 47. Windows cut by shared code, with the adapter only counting tokens

*   **Pros**: A second adapter would not write the cutting again, and a test
    with a stand-in adapter would run it.
*   **Cons**: An adapter of two functions, for the one adapter there is.
*   **Reason for Rejection**: Rejected by author: cutting windows is the
    adapter's work (T15).

#### 48. A check of the machine's memory before the model loads

*   **Pros**: A machine that cannot hold the model would be told before it
    crashes.
*   **Cons**: The browser does not say how much memory is free; what it
    reports is the installed memory, rounded and capped at 8 GB. This is the
    device check the setting replaced.
*   **Reason for Rejection**: Not built: no device check. The pattern stage
    is saved before the model loads, and a load that was cut off leaves a
    notice that names "patterns only" (D14, CUJ 18).

#### 49. Go on after a window that fails, or start a new worker after one dies

*   **Pros**: One bad window would cost one page, not the rest of the
    document.
*   **Cons**: A second way to load the model during a stage, and a limit to
    choose for when to give up.
*   **Reason for Rejection**: Rejected by author: the stage fails at that
    page and keeps the pages before it (G19).

#### 50. The rules in the core, over the model's raw spans kept on disk

*   **Pros**: The browser tests would run the rules, and a threshold could be
    changed without reading the pages again.
*   **Cons**: The stored file is about four times larger (about 29 raw rows
    a page against about 7 shown) and needs a shape of
    its own, and the join would run on every change in the panel. Changing a
    threshold without a reread is not asked for.
*   **Reason for Rejection**: Rejected by author when the draft was checked
    against the brief, and not reopened: the rules run in the worker, and
    unit tests cover them (T8, T19).

#### 51. Offer in the model stage a value whose pattern review was closed

*   **Pros**: A value the pattern stage found, and the user closed on, would
    not go unmarked in that run.
*   **Cons**: Rows would appear in a model review the user has already
    started. Both stages are one panel, and the user saw the value there.
*   **Reason for Rejection**: Rejected by author: the next run offers it
    again (T6).

#### 52. Drop a stored model review when the model changes

*   **Pros**: A review always shows what today's model and thresholds would
    show. In the first revision of this design.
*   **Cons**: Each model update costs the user a review in progress, with its
    unticks, and a read of several minutes. Nothing in a stored finding
    depends on the model.
*   **Reason for Rejection**: Rejected by author: a stored model review is
    kept (T22).

#### 53. Each new worker writes storage and hashes with its own code, or the helpers move into the `storage` zone

*   **Pros**: With its own code the download worker imports nothing but its
    protocol. In `storage` no new zone is needed. Both were in an earlier
    revision of this design.
*   **Cons**: With its own code, the private file system's write, the path
    checks and SHA-256 would each exist three times. The `storage` zone is
    built without the browser's types, so the helpers do not compile there,
    and it would no longer be free of browser code.
*   **Reason for Rejection**: Rejected by author: the helpers move into a
    browser-only zone of their own (T21).

#### 54. Delete the stored model when the user chooses "patterns only", or never

*   **Pros**: Deleting by itself frees 665 MB with no new control. Never
    deleting needs no code.
*   **Cons**: Deleting by itself would download 665 MB again, unasked, when
    the user switched back, since the agreement stays. Never deleting leaves
    clearing the site's data as the only way, which also deletes projects
    kept in the browser.
*   **Reason for Rejection**: Rejected by author: one action in Settings that
    removes the model and the agreement together (T23).

#### 55. Keep running the older model while a newer one downloads

*   **Pros**: Auto would stay usable during a model update, when a working
    model is still on disk.
*   **Cons**: The worker would read its spec from storage as well as from
    the code; two versions of the model's behaviour would be in use; old
    pieces would have to be kept from deletion while a stage loads them.
*   **Reason for Rejection**: Rejected by author: not a concern before there
    are users and updates.

#### 56. A "read the rest" action after a stage was stopped

*   **Pros**: A stopped document could be finished without reading its first
    pages again.
*   **Cons**: A model stage with no pattern stage before it, a third Accept
    in one undo step, and a new action in the panel. Pressing Auto again
    already offers only what is new.
*   **Reason for Rejection**: Rejected by author: not a concern for today
    (D48).

## Risks and Mitigations

Each risk has what reduces it, or says that its cost is accepted and by which
decision. Numbers are the spike's, with the limits given in "The Problem".

**What the model finds and misses**

| Risk | What reduces it, or why it is accepted |
| --- | --- |
| About one model row in five is wrong and opens ticked: more than one a page on dense forms. It was one in seven before Company went to 0.6 (T31). Accepting without reading marks it | A threshold per kind; strong rows are marked as such and listed first; one undo takes the run back. The cost is accepted (D8, D28) |
| About a third of whole addresses are one row. The rest are several rows or leave a part unmarked | The join (D34). The model cannot return a span longer than 8 words; accepted |
| A value written one letter to a box is mostly missed by both stages | None. Reading form layout is a non-goal |
| Most SSNs on US forms are found by neither stage: the packs found 6 of 90 and the model adds fewer than 27 at its threshold of 0.8 | None in this phase. The user marks them by hand; approval spreads a marked value to its other places |
| Indian names and addresses are found less often than US ones: 0.91 against 0.97 for names, 0.82 against 0.91 for addresses | None. Accepted |
| Company rows scored from 0.6 to 0.9 are offered, and few of them are right: about one in five of the spike's rows in that band. They open ticked and are not strong. Company rows are 64% right at 0.6, against 88% at 0.9 | Accepted, to find employers on resumes, which score below 0.9 (T31). Names scored under 0.6 are still not offered: 86% found where 88% was possible at 0.5 |
| A value that crosses a page break is found as two halves or not at all | Accepted (D51, D64). The spike's set held one such value |
| The 649 MB file is not the full model: 1 to 2% of spans differ, and its accuracy at 2,048 tokens was not compared on the whole set | The third parity tier lists every difference from the spike's rows. Accepted (D26) |
| Windows of 2,048 tokens are past the 512 the model was trained at | On the spike's set precision rose and recall stayed within two points. Accepted (D29) |
| The thresholds were chosen on the documents they are reported on, and no second model was measured | The measuring harness stays on the spike's branch. Accepted (D27, D40) |
| The guards drop a span without telling the user. A position error over a whole page would read as "nothing found" | The positions are checked on committed texts and on the loaded model; the run file counts dropped spans. Accepted |
| The word splitter is JavaScript's, the references Python 3.12's. The 9,754 characters Unicode has added since version 15.0 are word characters to JavaScript and not to Python 3.12, so a text holding one is split into other words than the library's, and the model reads it differently. The gap grows as browsers move to newer Unicode versions | Every character Unicode 15.0 assigns is split as Python splits it. JavaScript's regular expressions cannot name a Unicode version, so matching Python there would need a generated table. Accepted (owner, 9 Dec) |
| A value unticked in the model stage is rejected for the document. If the model had the wrong kind for it, a later run with other packs, which could have found it, does not offer it | Gone since 19 Dec 2026: a later run offers a rejected value again, unticked ([auto-mode.md](./auto-mode.md), D18). Before, it was accepted (D8) |

**Running the model**

| Risk | What reduces it, or why it is accepted |
| --- | --- |
| A machine cannot hold the model, and the tab crashes on every press of Auto. Memory was measured on one machine with 18 GB | The pattern stage is saved before the model loads. After a crash the model stage's notice names "patterns only" (CUJ 18). No check before loading (alternative 48, D31) |
| Without the two headers the model uses one thread: about 11 minutes for 100 dense pages against about 3.3 | The headers are required of the future host (D68). The run file records the threads |
| The document is locked for the minutes the model reads. Users may stop the model to mark by hand, which leaves a document partly read | Stop keeps what was found. Accepted until users ask (author, 8 Dec). Gone since 2026-12-23: the document can be marked by hand while the model reads ([mark-during-review.md](./mark-during-review.md)) |
| After a model stage's review ends, nothing in the app says which pages the model did not read | The notice lasts as long as the review. The run file keeps the pages for a maintainer. Accepted (D44) |
| A value the pattern stage found, and whose review the user closed, is offered by neither stage in that run | The next run offers it. Accepted (author, 8 Dec) |
| The self-test or the runtime fails on one machine, on every run | The message names "patterns only". The stored pieces are hashed once in a session, not at every press |
| The model hits file is rewritten after each page, and no page limit is enforced | Estimated at a few hundred kilobytes for 300 pages, from the rows a page the spike measured. Accepted |
| An upgrade of ONNX Runtime Web, or a change to the security policy, stops the runtime from starting | A test in every run starts the real worker under the shipped policy (section 14) |

**The download and the stored model**

| Risk | What reduces it, or why it is accepted |
| --- | --- |
| This is the app's first request beyond its own files | Only the download worker makes it. It is never sent a page, a finding or a setting, and its zone may not import theirs. Each request is a `GET` with no body, cookie, query or referrer. The security policy names the one host. The network test fails on anything else |
| A piece is changed at the host or on the way | Each piece is checked against a SHA-256 in the spec, which ships with the app's own code. A wrong piece is never stored |
| The tokenizer library is third-party code in the model worker, and may not give Python's tokens | One exact version, no dependencies, given parsed files, makes no request. The committed parity test compares its tokens; the network test fails on any request. It gave Python's tokens for every word but one that ends in U+FEFF: its `Strip` step trims JavaScript's whitespace, which holds U+FEFF, where Python's trims Unicode's White_Space. No word or prompt part starts or ends with a White_Space character, so the step changes nothing in Python; the adapter drops it from the parsed `tokenizer.json` before the library gets it, and the file stays the authors' (owner, 9 Dec) |
| Auto cannot be used while about 665 MB arrive, at first use and at every model update. With the user agreed and no connection, the download fails at start-up | Auto is blocked only when the setting asks for the model. The failed state names "patterns only". Accepted (D45) |
| A connection that stays open and delivers nothing | A piece with no bytes for 60 seconds fails the download; "download again" continues (T16) |
| Until a host is chosen, the model can be had only from the local preview server | Hosting is a non-goal. The address is one value in the spec (T14) |
| The model shares the site's storage with projects kept in the browser: 665 MB more, and twice that while an update arrives. The browser clears a site's storage as a whole | The app asks the browser to keep the site's storage. The older pieces are deleted as soon as the new ones are checked. "Remove the model" frees the space without touching the projects (T23) |
| The browser removes the stored model, or the user clears the site's data | The agreement goes with it, so the next press asks again and downloads again |
| Two tabs: one deletes an older model's pieces, or removes the model, while the other's model stage is loading them; or each runs a model of 2.5 GB | In the first case that stage fails with `model-missing`. The second is accepted: one run per project, not per browser |
| A project folder in the browser's storage is already named `models` | The name is reserved from this phase on. There are no users yet; recorded, not handled |
| The five new stand-in codes can never change once shipped. A custom type an earlier build made, named Company, Tax ID, Passport, Licence or Account ID, already holds the same code. The stored table is checked for one code per type, not one type per code, so a pseudonymised file would then show two types under one code | There are no users yet; recorded, not handled |

## Non-Functional Requirements

*   **Privacy.** The app's rule is that nothing a user loads leaves the
    browser. This design adds the app's first request beyond its own files. It
    is a download: `GET` requests and nothing else, made by a worker that is
    never sent a page, a finding or a setting. That worker's zone may import
    only its own protocol, `storage` and `browser-store`, none of which holds
    the type of a page, a finding or a setting. The network test fails on any
    other request (G25). In this phase the pieces are under the app's own
    address; the request leaves it once a host is chosen.
*   **Memory.** The model holds about 2.5 GB in the tab while it runs, at
    the window size this design uses, and peaked at 2.4 to 2.8 GB while it
    loaded, measured on one machine with 18 GB, on WebAssembly, with the
    model stored as one file. Read from pieces straight into one buffer, the
    peak should be higher by at most one piece; the second by-hand check
    reads it. Releasing the model inside a worker that lives on gave nothing
    back there; ending the worker did. That is why the worker lives for one
    model stage.
*   **Speed.** 100 densely filled pages are projected at about 3.3 minutes
    on four threads and about 11 minutes on one. These are the model's time
    alone, measured on that one machine on the browser page's main thread,
    not in a worker, from a few windows of each size. There is no time limit
    on a run; the user stops a stage. Threads need two response headers; the
    production host, not yet chosen, must send them.
*   **Storage.** About 665 MB in the browser's private file system, and
    twice that while a model update arrives. "Remove the model" frees it.
*   **Licences.** Apache 2.0 for the model and MIT for its base encoder. The
    licence texts and the authors' notice travel with the published pieces
    and with the committed tokenizer files.
*   **Accessibility.** WCAG 2.2 level AA, as the rest of the app. New here:
    the dots are buttons with names that give stage, count and state, a
    click area of at least 24 pixels, and a shape for the current one; the
    download's progress is text as well as a bar; a stage becoming ready
    and every refusal are status messages a screen reader reads; the panel
    never moves focus or switches stage by itself.
*   **Older data.** A `settings.json` written before this phase opens with
    the new fields at their defaults. The pattern stage's stored files keep
    their names, formats and versions. There are no users yet, so nothing is
    migrated.
*   **Turning it off.** The setting "patterns only" runs the pattern stage
    as phase 4 built it, under this phase's lock and approval rules, with
    nothing downloaded or loaded.

## Additional Resources

Apart from the phase 4 design's Terms, the design does not need these to be
read. They are where its numbers and its history are.

*   `phase-6-research/gliner2-spike.md` and
    `phase-6-research/gliner2-spike-followup.md`, on the branch
    `claude/phase-6-ner-spike-80c085` at commit `aaaf2b3`: every measurement
    quoted, with the tables behind them and the tools that made them.
*   `docs/designs/auto-mode.md`: the phase 4 design this one builds on and
    partly replaces (section 15).
*   `docs/designs/composable-engine.md`: the engine's zones, Session, gate,
    effects and stored formats.
*   Issues [111](https://github.com/Sahil333/redactorator/issues/111),
    [112](https://github.com/Sahil333/redactorator/issues/112) and
    [113](https://github.com/Sahil333/redactorator/issues/113): the three
    pieces of work this design leaves for later.
*   `docs/PRD.md`, `docs/HLD.md` and `docs/Implementation-Plan.md`: the
    documents this design departs from (appendix A).
*   The author's working files, which are not part of the repository: the
    brainstorm's brief with decisions D1 to D75, the reports of its two
    reviews, and the reports of this design's two reviews of 8 December.

## Appendix A: Changes proposed to the live documents

`docs/PRD.md`, `docs/HLD.md` and `docs/Implementation-Plan.md` are copies of
documents the author keeps elsewhere and are not edited in the repository.
This is what the design changes in them, for the author to carry over.

| Document | What changes |
| --- | --- |
| PRD | Its statement that the app makes no outside request: the app now downloads the model's files, and sends nothing |
| HLD | Its single detection worker; its detection levels "full, standard, basic", the device check and the level banner; the fourth item of its detection stack; its building-blocks row for Transformers.js; models from public hosts; the service worker that caches models |
| Implementation Plan | The phase 6 row and paragraph: recall per level on real documents, three reference devices, models from public hosts, and the level recorded per document and on the certificate all go. Its spike track, its 200 labelled documents, phase 8's allowlist of outside addresses, and its testing strategy for the model |

## Appendix B: Changes after the design reviews

Two full reviews ran on 8 December 2026, each with eleven reviewer runs, and
a third pass of three runs on the plan alone.

**After the first review:** a Risks and Mitigations section; the model stored
and fetched as one object per piece, in place of one file fetched in ranges;
the model worker started when its stage starts, not at the press; the
agreement moved out of `settings.json`; cutting windows moved into the
adapter; a stall limit on the download; a probe that starts the runtime
before the model is read; the self-test on the adapter's own spans; the
goals reworded to what the proof shows; the implementation plan rewritten by
slice, with the shapes and the wording.

**After the second review:** the model worker waits for the pattern stage's
files to be written; the pieces are read straight into one buffer; a stored
model review is kept when the model changes; the storage helpers and SHA-256
move out of `host-browser` (T21); "Remove the model" in Settings; the licences;
a table of the download's states in place of the diagram; the slice tables
completed with the files each slice breaks.

**After a third review, of the plan alone:** the storage helpers go into a
browser-only zone of their own, since the `storage` zone is built without
the browser's types; why a control is disabled is said in the message area
and to a screen reader, not in the top bar; a slice's file table is the
expected list and no longer a limit; the shapes carry the thread and
dropped counts across a reload; the sentences for users corrected.
completed with the files each slice breaks.

--------------------------------------------------------------------------------

## Detailed Implementation Plan

This plan's sections are numbered P1 to P6, to keep them apart from the
Technical Plan's sections 1 to 15, which it calls "TP 5", "TP 11" and so on.

Every path is relative to the repository's root. A second path in the same
table cell that starts without `app/`, `engine/`, `tests/`, `tools/`,
`fixtures/`, `dataset/` or `docs/` is in the folder of the path before it.
"New" is a file that does not exist today, "Changed" one that does, "Moved"
code that changes its file and not its body.

### P1. The order of the work

Two lines of work. S0 to S7 need neither the model file nor the export's
Python packages: apart from S0's one test of the real worker's start, they
are built and tested against a fake model worker and fake pieces. E1 and A1
to A4 need both; they build the tools and the real worker's inside. S4 to S7
are not released one by one: a sentence S4 adds may name a control S7
brings.

| Slice | What it delivers | Needs |
| --- | --- | --- |
| S0 | The two headers. ONNX Runtime Web built into the app. The model protocol. A model worker that starts the runtime with the probe. The test that it does so under the preview server's security policy | nothing |
| E1 | The export, publish and reference tools, ported into `tools/model/` | nothing |
| S1 | The spec (its list of files left empty), the kinds, the five mark types, the page loop and the model client | S0 |
| S2 | The stage in the state, the commands, the gate and the stored formats; the two settings; the tests' way to choose what Auto runs. One stage still runs | S1 |
| S3 | The resolver's `owned` input | S2 |
| S4 | The download: the worker, the stored pieces, the root state, the agreement, the button and the question | S2 |
| S5 | The model stage of a run, with the two-dot panel: hits saved as they arrive, notices, a reload | S3, S4 |
| S6 | One undo for a run; the marks in the documents list | S5 |
| S7 | The settings section: what Auto runs, a switch per kind, "Remove the model" | S5 |
| A1 | The word splitter, the prompt, the tokenizer and the word positions, with the first parity tier | S1, E1 |
| A2 | The tensors, the graph and the decoding; the spec's list of files; loading the real model in the worker; the second parity tier | A1, S4 |
| A3 | The windows, the guards, the self-test, the rules and the hits: the real worker reads pages | A2 |
| A4 | The third parity tier and its list of differences | A3, S7 |

*   **S0 goes first.** Only the real worker can show whether the runtime
    starts in a module worker, under the preview server's security policy
    (which allows a worker only from the app's own address), with threads. Its
    proof is the test `tests/e2e/model-runtime.spec.ts`. If that test cannot
    be made to pass, the slice stops and the author decides between one thread
    only and a change to the policy, before any slice but E1 is built. E1
    touches only `tools/` and does not wait.
*   **What may be built at the same time:** E1 with anything; S3 with S4; A1
    to A3 with S2 to S7, once what each needs is merged. S6 and S7 both
    change `app/ProjectView.tsx`, so one follows the other, in either
    order.
*   **Files several slices edit.** `.fallowrc.json` and `package.json` are
    edited by slices of both lines. A slice adds or removes whole entries in
    them and reorders nothing. When two branches both changed one, the
    second to merge rebases and keeps both sets of entries.

### P2. Rules for every slice

*   **`pnpm test` passes at the end of each slice.** It runs the pack build,
    the typecheck of every folder, the zone rules, the unit tests, the tools'
    tests, the browser tests with coverage, and the audit.
*   **What a slice writes** (T26). Its table is the list of files it is
    expected to write, with the README of any folder it changes or makes. A
    slice that must change another file to keep `pnpm test` passing changes
    it, and names the file and the reason in its pull request. One limit
    holds: it never changes a file under `engine/detect/`, `engine/pdf/` or
    `tests/oracle/` this way. If it seems to need to, it stops and asks the
    author.
*   **What Auto runs in a test.** From S2 on, `openApp` in `tests/e2e/app.ts`
    sets "patterns only" before the app starts, unless the test asks for the
    model. An existing test that presses Auto then keeps running the pattern
    stage alone. How: it first opens a static file of the app's own address,
    and from there writes one complete settings file into private storage
    (the format's name and version, the default appearance, no custom types,
    `auto` as `"patterns"`, no kinds); then it opens the app. It writes once
    for each call, never from a script that runs at every load, and never
    over a settings file that is already there, so a test that reloads keeps
    what it stored. A test that checks what is in storage passes
    `{ auto: "untouched" }`, and nothing is written.
*   **A model that counts as stored, in a test.** From S4 on, the helper
    `storedModel` in `tests/e2e/auto.ts` writes the fake pieces, the marker
    and the agreement into private storage before the app starts.
*   **The audit exemption.** `pnpm exec fallow audit` fails a change that
    adds a file or an export nothing uses, and scores each function against
    the browser tests' coverage. Two things follow, both written into
    `.fallowrc.json` in a block whose comment names this section:
    *   *Until the app imports it,* a file a slice adds for a later slice to
        use is listed with `unused-files`, `unused-exports` and
        `complexity-crap` set to `warn`: until S5 no browser test reaches
        such a file, and the audit scores code no test reaches on an
        estimate. Each slice lists the files it makes that nothing imports
        yet, and takes off any that its own code now imports. The list is
        gone when the later of S5 and A3 has merged.
    *   *To stay:* `complexity-crap` is a warning for
        `engine/detect-model/**`. The browser tests replace that worker with
        a fake past its probe, so they never reach its pipeline; unit tests
        cover it (T19). Its other limits still hold. This entry stays when
        the list above has gone. It is the second standing exemption, beside
        the one for `tools/**`.
*   **Unit tests, by exception.** AGENTS.md says "unit tests only where a bug
    shows they help". The author approved unit tests for the model worker's
    code, which no browser test can reach (T19): `parity.test.ts`,
    `parity.model.test.ts` and `pipeline.test.ts`. Unit test files that
    exist already are changed to follow the code they test, and three gain
    cases: `resolver.test.ts`, `standIns.test.ts` and `project.test.ts`.
*   **The parity run.** `pnpm parity` is run by whoever changes the model's
    spec, the runtime's version or a file under `engine/detect-model/`, and
    its result goes into that pull request.

### P3. Shapes decided here

So that no slice has to choose them. They are declarations, not code to copy.

**The spec and the kinds** (`engine/model/modelSpec.ts`, `kinds.ts`,
`modelFiles.ts`):

```ts
type KindId = MarkType;            // "person", "address", "company", "tax-id", …  (S0 writes MarkType)
interface ModelKind { id: KindId; name: string; labels: string[]; threshold: number; onByDefault: boolean }
interface ModelPiece { size: number; sha256: string }
interface ModelFile { name: "model.onnx" | "tokenizer.json" | "tokenizer_config.json";
                      size: number; sha256: string; pieces: ModelPiece[] }
interface ModelSpec {
  id: string; revision: string; adapter: "gliner2";
  base: string; files: ModelFile[]; stallSeconds: number;
  labels: string[]; kinds: ModelKind[];
  join: { kind: KindId; onlyJoined: string[] };
  strongFrom: number; windowTokens: number;
  selfTest: { text: string; spans: { label: string; start: number; end: number }[] };
}
kindsOn(spec, switched: Partial<Record<KindId, boolean>>): KindId[]
kindOf(spec, label: string): ModelKind | undefined
storedPath(file: ModelFile, piece: number): string   // "models/<file.sha256>/<piece>"
```

**The model protocol** (`engine/model-protocol/messages.ts`; its `parse.ts`
reads both requests and replies as unknown data). `RunNumber` and the parser
of a `Hit` are the pattern protocol's, moved to the `model` zone.
`ModelStageErrorCode` is declared once, in `engine/model/errors.ts`, and
imported here. A page is sent as the pattern protocol sends it.

```ts
type ModelRequest =
  | { type: "load"; run: RunNumber; kinds: KindId[] }
  | { type: "page"; run: RunNumber; page: PageIndex; chars: string[] };
type ModelReply =
  | { type: "ready"; run: RunNumber; specId: string; threads: number }
  | { type: "hits"; run: RunNumber; page: PageIndex; hits: Hit[]; dropped: number }
  | { type: "failed"; run: RunNumber; code: ModelStageErrorCode; threads?: number };
```

**The download protocol** (`engine/fetch-protocol/messages.ts`). This zone
may import nothing, so it declares its four codes and its own small checks
of unknown data itself.

```ts
type FetchErrorCode = "fetch-failed" | "hash-mismatch" | "storage-full" | "storage-failed";
type FetchRequest = { type: "status" } | { type: "agree" } | { type: "download" }
                  | { type: "check" } | { type: "remove" };
type FetchReply =
  | { type: "status"; stored: boolean; agreed: boolean; bytesInAll: number }
  | { type: "progress"; done: number; of: number }
  | { type: "ready" }
  | { type: "checked"; removed: number }        // pieces found missing or wrong, now deleted
  | { type: "removed" }
  | { type: "failed"; code: FetchErrorCode; status?: number };
```

**The codes** (`engine/model/errors.ts`):

```ts
modelStageErrorCodes  = "model-missing" | "model-damaged" | "runtime-failed"
                      | "self-test-failed" | "inference-failed"
detectionErrorCodes  += those five
downloadErrorCodes    = "fetch-failed" | "hash-mismatch" | "storage-full" | "storage-failed"
```

`downloadErrorCodes` is what the engine's interface shows. The core's
model-store client is the one place that turns a `FetchErrorCode` into it,
typed so that a difference between the two lists fails the typecheck.

`engine/api/errors.ts` gains the refusals `model-checking`, `model-absent`,
`model-downloading` and `model-failed` (S4), and `model-in-use` for a removal
refused (S4 while downloading, S5 while a model stage runs). A worker that
cannot start, dies or sends an unreadable reply uses the existing
`detector-not-started` and `detector-failed`. Hand marking, undo and a new run
during a run are refused with the existing `busy-detecting`; approval with a
review open with the existing `findings-open`. A download's failure is shown
through the model's state. It is not added to the engine's list of problems,
which holds faults in stored projects.

**The clients** (`engine/core/detect-client`). `Page` is a name S1 gives the
page type `detectionClient` takes today, which is written inline: an index
and its characters as strings.

```ts
pageLoop<Reply>(given: {
  pages: Page[];
  send(page: Page): void;
  // what a reply means for the page that was asked:
  // its hits, a failure with its code, or undefined for a reply that is not about a page
  hitsOf(reply: Reply, page: Page): Hit[] | { failed: DetectionErrorCode } | undefined;
  onPage(page: Page, hits: Hit[], reply: Reply): void;
}): {
  reply(reply: Reply): void;                 // the client hands in each reply of the current run
  fail(code: DetectionErrorCode): void;      // the client reports a dead or unreadable worker
  stop(): void;
  done: Promise<"finished" | "stopped" | DetectionErrorCode>;
}

modelClient(start: () => WorkerChannel): {
  run(given: { kinds: KindId[]; pages: Page[];
               onReady(specId: string, threads: number): void;
               onPage(page: PageIndex, hits: Hit[], dropped: number): void })
    : Promise<{ ended: "finished" | "stopped" | DetectionErrorCode; threads?: number }>;
  stop(): void;
}
```

**State and interface** (`Stage` in `engine/model/detection.ts`; the rest in
`engine/api/state.ts` and `engine/api/facade.ts`). Field names that exist
today are kept.

```ts
type Stage = "patterns" | "model";
type ModelState =
  | { is: "checking" } | { is: "absent"; agreed: boolean }
  | { is: "downloading"; done: number; of: number }
  | { is: "ready" } | { is: "failed"; code: DownloadErrorCode; status?: number };
EngineState.model: ModelState
Engine.model.download(): void            // records the agreement, starts the download
Engine.model.remove(): Result            // deletes the pieces and the agreement; refused with model-in-use

DocumentDetection = {
  run: today's `run`, which gains `stage: Stage` while it is running;
  reviews: Partial<Record<Stage, today's `findings`>>;      // replaces `findings`
  notices: Partial<Record<Stage, today's `notice`>>;        // replaces `notice`
  nextUndo?: StepTag;                                       // its new shape arrives in S6
  can: { run: true | ErrorCode; stop: boolean;              // the reason arrives in S4
         confirm: Record<Stage, boolean>; close: Record<Stage, boolean>; dismiss: Record<Stage, boolean> };
}
StepTag (findings) = { kind: "findings"; run: string; stages: Partial<Record<Stage, { values: number; marks: number }>> }
Settings += { auto: "patterns" | "patterns-and-model"; kinds: Partial<Record<KindId, boolean>> }
SettingsChange = Partial<Pick<Settings, "appearance" | "auto" | "kinds">>
Session.findings.*(document, stage, …)   // setTicked, setAllTicked, choose, setEdges, confirm, close, dismissNotice
```

The session's change that records an Accept (`findingsApplied`) gains the
run's id and the stage, from S2 on, so that S6 can join two Accepts.
`ApprovalPlan.unmarkedFindings` is deleted: approval is refused while a
review is open, so the count could only be zero.

**Stored formats** (`engine/core/formats/findings.ts`), named
`redactorator-model-hits` and `redactorator-model-run`, each at version 1,
beside the existing three:

```ts
ModelHits  = { run: string; specId: string; threads?: number;
               owned: { keys: string[]; places: FindingPlace[] };
               pages: number; read: PageIndex[]; hits: Hit[]; dropped: number;
               ended?: "finished" | "stopped" | "failed"; code?: DetectionErrorCode }
ModelRun   = { run: string; ended: "finished" | "stopped" | "failed"; code?: DetectionErrorCode;
               specId: string; threads?: number; pages: number; notRead: PageIndex[];
               hitsPerLabel: Record<string, number>; dropped: number }
```

The hits file keeps the thread count and the running count of dropped
spans, so a run file can be written from it after a reload. `threads` is
absent when the runtime never started.

The model stage's state file uses the pattern stage's state format, whose
dropped reasons gain `interrupted`: a model stage cut off before it read a
page. That is phase 4's mechanism for a notice with no review. It is stored,
shown until the user dismisses it or runs Auto again, and deleted then. In
private storage, `models/<hash>/<piece>` are the pieces,
`models/<hash>/stored` the marker of a file whose pieces are all there, and
`models/agreed` the agreement; each marker is an empty file. Asking for the
status creates none of them.

### P4. Wording

The sentences the slices put in `app/errors.ts` and the components. Phase 4's
sentences for the pattern stage stay as they are, apart from the undo
dialog's title and the approval warning this design removes. Why a control
is disabled is its description for a screen reader and its hover text, and
nothing in the message area (T25); the app chooses the sentence from the
control and from whether a run is going or a review is open.

| Where | Words |
| --- | --- |
| Download question, title | Download the model? |
| Download question, text | Auto can find more with a model. It is a 665 MB download, kept in this browser. (The owner asked, 11 Dec, after testing, for a much shorter text that neither lists what the model finds nor says the documents are not sent anywhere; these words are the planning session's, not yet the owner's) |
| Download question, buttons | One row: "Run without the model" at its left end; "Cancel" and "Download" at its right (owner, 11 Dec, after testing) |
| Auto button while it looks for the model | Auto, disabled. Its description and its hover text: Checking for the model. |
| Auto button while downloading | Downloading 43% |
| Auto button after a failed download | Download failed |
| After a failed download, on pressing it | The model could not be downloaded. To run Auto without the model, choose "Patterns only" in Settings. Button: "Download again" |
| After a failed download, disk full | There is not enough space to keep the model. It needs about 665 MB free. Free some space, then download again. To run Auto without the model, choose "Patterns only" in Settings. Button: "Download again" |
| Progress during a run | None in the message area (owner, 11 Dec, after testing): the Auto button's line and the dots show it |
| Said to a screen reader only, by a visually hidden live region, each once (proposed by the planning session, 11 Dec, not yet the owner's) | As a run starts: "Auto is running on this document." As a stage's review opens: "Pattern findings are ready: 9 to review." or "Model findings are ready: 14 to review."; "Findings are ready: 9 to review." for a run of the pattern stage alone. As the run ends: "Auto has finished.", unless the end shows a line in the message area, which is read out |
| Hand marking or undo, a run going (gone since mark-during-review.md, 23 Dec, as the row for a review open is) | Auto is running on this document. When it finishes, or you stop it, accept or close its findings to mark by hand or undo. |
| Approve, a run going | Auto is running on this document. When it finishes, or you stop it, accept or close its findings before you approve. |
| Approve, a review open (its words changed by mark-during-review.md, 23 Dec) | Accept or close this document's findings before you approve. |
| Auto, a run going on another document | Auto is running on <name>. Wait for it to finish, or stop it there. Its description and hover text, not a line in the message area (owner, 11 Dec, after testing) |
| Auto, a review open | Accept or close the findings first. |
| Hand marking or undo, a review open and no run going (owner, 9 Dec; no longer a line in the message area, owner, 11 Dec, after testing) | This document has findings waiting. Accept or close them to mark by hand, undo, approve or run Auto again. |
| Dot, pattern stage | "Pattern findings: searching page 3 of 30"; "Pattern findings: 9 to review"; "Pattern findings: accepted"; "Pattern findings: closed"; "Pattern findings: nothing found" |
| Findings panel, its heading | "Pattern findings" or "Model findings", the stage in front, when the panel has dots; "Findings" for a run of the pattern stage alone, as in phase 4 (owner, 10 Dec) |
| Dot, model stage | "Model findings: waiting"; "Model findings: starting", before its first page (slice S5); "Model findings: reading page 12 of 30"; "Model findings: 14 to review"; "Model findings: accepted"; "Model findings: closed"; "Model findings: nothing found" |
| Model stage found nothing | The model found nothing more. Not in the message area when the pattern stage found nothing too, whose line "Auto mode found nothing new in this document." is then the only one; nor, as no stage's "found nothing" line is, once a review of the run has been accepted or closed: while the panel shows, the section header says "nothing found" (owner, 11 Dec, after testing pull request 131: the one line, and no "found nothing" line once the review has ended when the other stage found something; that the model's line goes too once the review has ended is the planning session's reading) |
| Notice, pages not read | After Stop: "The model did not read pages 12 to 30." After a failure: "The model stopped at page 12 and did not read pages 12 to 30." For one page: "… did not read page 30." A stage that ends with `detector-failed` or `inference-failed` before it reads a page says the same from page 1: "The model stopped at page 1 and did not read pages 1 to 30." (owner, 10 Dec) |
| Notice, cut off before any page | The model stopped before it read a page. If this happens each time, this computer may not have enough free memory for it. To run Auto without the model, choose "Patterns only" in Settings. It has Dismiss only, no Run (owner, 10 Dec) |
| Notice, runtime or self-test failed, or the worker did not start | The model could not be used on this computer. To run Auto without the model, choose "Patterns only" in Settings. |
| Notice, stored pieces missing or wrong | The stored model was incomplete or damaged, so the model did not run. If pieces have to be downloaded again, the Auto button shows it. |
| A model row | found by the model; and "strong match" when it is |
| A model row's type control, as its description | If the type is wrong, change it here. Unticking the row leaves this value in the file. (Until 19 Dec 2026 the second sentence was "Unticking the row means this value is not offered again in this document.") |
| Undo dialog | Undo Auto's marks? 43 marks for 23 values. One line, summed over the stages its step holds; "1 mark for 1 value." (owner, 11 Dec, after testing) |
| Documents list, marks | "Auto is running" and "Findings to review" |
| Settings, the section | Auto, the second tab, after Appearance; there is no tab Patterns (owner, 11 Dec, after testing). In this order: "What Auto runs": "Patterns only" or "Patterns and the model". "Patterns": what the tab Patterns held, unchanged. "What the model looks for": one switch per kind. "Remove the model". Under the switches: "A change takes effect the next time you press Auto. Choosing the model again may start its download. Later versions of the model download by themselves." |
| Settings, no kind switched on (T27) | No kind is switched on, so Auto runs patterns only. |
| Settings, removing the model | Button: "Remove the model (665 MB)". Question: Remove the model from this browser? Auto will ask before it downloads it again. While it cannot be removed: during a run that has a model stage, "The model is in use. Remove it when Auto has finished."; while the model downloads, "The model is downloading. Remove it when the download has finished." (T28). While nothing is stored it is disabled with no sentence |

### P5. Target files, by slice

#### S0: the runtime under the preview server's policy

| File | Change | What and why |
| --- | --- | --- |
| `package.json`, `pnpm-lock.yaml` | Changed | `onnxruntime-web` at exactly 1.31.1, the version the spike measured, under `dependencies`. `typecheck` gains the three new configurations, which it lists by hand |
| `vite.config.ts` | Changed | The preview server's headers gain `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` (G26), and the dev server, which sets no headers today, gets the same two. The runtime's `.wasm` and loader are emitted as the app's own files |
| `.fallowrc.json` | Changed | Zones `model-protocol` (may import `model`) and `detect-model` (may import `model`, `model-protocol`); `core` and `tests` gain `model-protocol`. The exemption block of P2, with the two files of `engine/model-protocol/` on its list |
| `engine/model/errors.ts` | Changed | `modelStageErrorCodes`, whose five codes also join `detectionErrorCodes`, which types a run record's code and is what a stored run file is read against |
| `engine/model/detection.ts` | Moved | `RunNumber` and `isRunNumber` move in from `engine/detect-protocol/messages.ts`, so a second protocol can use them |
| `engine/model/findings.ts` | Moved | `parseHit` and the evidence parser move in from `engine/detect-protocol/parse.ts`, unedited |
| `engine/detect-protocol/messages.ts`, `parse.ts` | Changed | Each exports again what moved, under the same name. `engine/detect/` and `engine/core/formats/findings.ts` then need no change |
| `engine/model-protocol/messages.ts`, `parse.ts`, `tsconfig.json`, `README.md` | New | The messages of P3, and parsers that read a request and a reply as unknown data |
| `engine/detect-model/modelWorker.ts` | New | The entry. It imports the runtime through its WebAssembly-only entry (`onnxruntime-web/wasm`, if 1.31.1 has it; the default entry if not), sets the runtime's path to the app's own files and leaves the thread count at its default. On `load` it runs the probe and answers. Until A2 it then answers `failed` with `model-missing`: no slice before A2 can load a model |
| `engine/detect-model/probe.ts` | New | The probe graph's bytes, its input and the answer it must give: a few hundred bytes, with a comment giving the command of the `onnx` Python package that made them |
| `engine/detect-model/tsconfig.json`, `tsconfig.worker.json`, `README.md` | New | The plain files are checked without worker types, the entry with them, as `engine/detect` does |
| `engine/host-browser/workerChannel.ts`, `createBrowserEngine.ts` | Changed | `startModelWorker`, written as `startDetectionWorker` is, and passed to the core |
| `engine/core/createEngine.ts`, `engine/core/README.md` | Changed | Takes `startModelWorker` beside `startDetectionWorker`; the README gives that signature. Nothing calls it until S5 |
| `tests/e2e/fakes.ts` | Changed | The replacement worker scripts are served with the embedder header, which a worker script now needs |
| `tests/e2e/model-runtime.spec.ts` | New | Starts the built model worker itself, sends `load`, and expects `failed` with `model-missing` and a thread count equal to the smaller of four and half the machine's cores, rounded up. `runtime-failed` fails the test. The page must be cross-origin isolated |
| `tests/e2e/bundle.spec.ts` | Changed | One model worker script and the runtime's files, from the app's own address |
| `README.md`, `engine/README.md` | Changed | The root README says two lines of `workerChannel.ts` are exempt from the zone rules, because each names a worker's entry file; now three. Its list of workers gains one. The zone table gains two zones |

#### E1: the tools

Ported from the spike's branch at `aaaf2b3`, folder `tools/ner-spike/export/`.

| File | Change | What and why |
| --- | --- | --- |
| `tools/model/pyproject.toml`, `uv.lock` | New | A `uv` project of its own. The export's packages (`gliner2` 2.2.0, `torch`, `onnx`, `onnxruntime`) are in a dependency group `export`, so running the tests installs none of them |
| `tools/model/export.py` | New | From `export.py` and `gliner_onnx.py`: the authors' weights at the pinned revision to one ONNX graph |
| `tools/model/variants.py` | New | From `variants.py`: the word-embedding table stored at 8 bits, the rest unchanged; the 649 MB file |
| `tools/model/publish.py` | New | Cuts each file into pieces of 8 MB, writes them under `models/published/` in the data folder with the licence texts and the authors' notice, and prints the spec's `files` field for a maintainer to paste |
| `tools/model/texts.json` | New | The made-up texts of the parity tests, about thirty, written for this slice. Between them they hold: plain names and addresses; an Indian name in Latin letters and one in Devanagari; accented letters; a ligature; an emoji, which is two UTF-16 units; digits and an underscore inside a word, where Python's `\w` and JavaScript's differ; runs of punctuation; tabs and several spaces; form lines of the shape "Label: value"; an empty text; and one line longer than a window |
| `tools/model/reference.py` | New | From `reference_dump.py`: for those texts, the library's words, word positions, tokens, tensors and spans; and the self-test's expected spans. It writes the committed parity file |
| `tools/model/tests/test_publish.py` | New | The cutting and hashing, on small made-up files. It needs no model and none of the export's packages |
| `tools/model/README.md`, `tools/README.md` | New, Changed | How to export a model, publish it, fill the spec and remake the references (CUJ 17); where the data folder is and what it must hold; that a new export has new hashes, so the spec and the published pieces always come from one run of `publish.py`. It records the licences of the model and its base encoder, read from their model cards |
| `package.json` (`test:tools`) | Changed | Runs `tools/model/tests` |

The spike's harness, benchmark and synthetic-document makers are not ported.
They stay on the branch.

#### S1: the spec, the kinds, the mark types, the clients

| File | Change | What and why |
| --- | --- | --- |
| `engine/model/modelSpec.ts` | New | The spec's type and the one spec. Its `files` is an empty list and its `selfTest` is empty: A2 and A3 fill them. Until then the build of S4 emits a `model-files.json` with no pieces, for which the status is always "not stored" and a download fails at once; the browser tests use their own list |
| `engine/model/kinds.ts` | New | `kindsOn` and `kindOf`, used by the core, the worker and the settings panel, so the three cannot disagree |
| `engine/model/modelFiles.ts` | New | `storedPath` and the markers' names. The model worker reads at these paths; the build writes them into `model-files.json` |
| `dataset/ground-truth.schema.json`, `dataset/README.md` | Changed | Five general types after the existing ones: Company, Tax ID, Passport, Driving Licence, Account ID. The list's description, which counts them, is corrected. `engine/model/markTypes.ts` reads the list, so it needs no change. They come in this slice because the spec names them |
| `engine/model/standIns.ts` | Changed | A stand-in code for each: `COMPANY`, `TAXID`, `PASSPORT`, `LICENCE`, `ACCOUNTID`. `ACCOUNT` is taken by Financial account |
| `engine/model/standIns.test.ts` | Changed | Its two counts of types, 73 and 72, become 78 and 77. Its check that no code repeats already covers the new ones |
| `tests/e2e/marking.spec.ts` | Changed | Three places. Its list of the 14 general types becomes 19, and its comment that Photo is the last is corrected. Its test that types "passport" (the test at line 141) expects the new built-in type Passport first, then the five grouped identifiers, and no "Add as a new type" row, since a typed name equal to a built-in type's is not offered as new |
| `engine/core/detect-client/pageLoop.ts` | New | The loop that is in `client.ts` today, with the shape of P3 |
| `engine/core/detect-client/client.ts` | Changed | Names its page type `Page` and hands its replies to the loop. It still owns the worker and its one listener, checks the run number and tells the two worker failures apart. Its behaviour does not change; the phase 4 tests prove it |
| `engine/core/detect-client/modelClient.ts` | New | Starts the model worker, sends `load`, waits for `ready`, hands replies to the loop, and ends the worker when the stage ends, stops or fails |
| `.fallowrc.json` | Changed | On the list: the spec, the kinds, the stored paths and the model client |

#### S2: the stage in the engine

| File | Change | What and why |
| --- | --- | --- |
| `engine/model/detection.ts` | Changed | `Stage`; the model stage's run record |
| `engine/model/project.ts` | Changed | `Settings` gains `auto` and `kinds`, with their defaults |
| `engine/core/formats/project.ts`, `project.test.ts` | Changed | Reads the two settings with defaults when absent and writes them; drops a `kinds` entry that names no kind. A `settings.json` written before this phase still opens |
| `engine/api/state.ts` | Changed | `DocumentDetection` by stage, as in P3. `ApprovalPlan.unmarkedFindings` is deleted |
| `engine/api/facade.ts` | Changed | The seven findings commands take a stage. `SettingsChange` widens |
| `engine/core/session/changes.ts`, `slices/detection.ts`, `slices/findings.ts`, `selectors.ts` | Changed | Every run and findings change names its stage, and the Accept's change also carries the run's id; a notice and a review per document and stage; the new `DocumentDetection` |
| `engine/core/session/gate.ts` | Changed | The two rules of TP 8 |
| `engine/core/session/effects/findings.ts`, `detect.ts`, `plan.ts` | Changed | Every function takes the stage and uses that stage's files. A run still has the pattern stage alone. The plan no longer counts unmarked findings |
| `engine/core/session/facade.ts`, `facade.test.ts` | Changed | The commands' new signatures. The test reads reviews and notices by stage, passes the stage to `setTicked`, `confirm` and `close`, and its approval plan loses the deleted field |
| `engine/core/stored/findings.ts`, `engine/core/formats/findings.ts` | Changed | The model stage's three file names and a reader for them, as functions of their own beside `findingsFiles` and `readFindings`, whose signatures do not change; the two formats of P3. The pattern stage's are not touched |
| `.fallowrc.json` | Changed | The spec and the kinds leave the list, since `formats/project.ts` now imports them. No file joins it: the model stage's names, reader and formats are new exports of files already in use, and are named in the slice's pull request as unused until S5 |
| `app/ProjectView.tsx` | Changed | It reads `findings`, which is now `reviews`. It is also where hand marking is switched off: now while a run is going on the document as well as while a review is open |
| `app/TopBar.tsx`, `AutoControls.tsx` | Changed | Hand marking, undo, Approve and Auto carry the lock's sentence as their description when it disables them. Nothing visible is added to the top bar |
| `app/useFindings.ts`, `FindingsPanel.tsx`, `ConfirmFindingsDialog.tsx`, `CloseFindingsDialog.tsx`, `RunNotices.tsx`, `useMessages.ts` | Changed | Pass the stage to every command and read reviews and notices by stage. The panel still shows the pattern stage alone. The message area shows the lock's sentence as one line |
| `app/ApproveDialog.tsx` | Changed | Loses the lines about findings that are not marked |
| `app/errors.ts` | Changed | The lock's sentences of P4, chosen by control and by state |
| `tests/e2e/app.ts` | Changed | `openApp` writes what Auto runs into stored settings before the app starts, and takes `{ auto: "untouched" }` (P2) |
| `tests/e2e/projects.spec.ts` | Changed | Its two tests that expect private storage to be empty after the app opens (lines 206 and 220) pass `{ auto: "untouched" }` |
| `fixtures/golden/expected/settings.json`, `fixtures/golden/project/.redactorator/settings.json` | Changed | Recorded again with the golden test's own update switch, not edited by hand: a saved `settings.json` now holds `auto` and `kinds`, and the test compares it byte for byte. `expected-old/settings.json` does not change: that test loads old storage and never writes settings |
| `tests/e2e/auto-review.spec.ts` | Changed | Its test "approving with the findings panel open warns of the values not marked" (line 321) is rewritten: Approve is disabled, with its sentence as its description and in the message area |
| `tests/e2e/auto-failures.spec.ts` | Changed | Its two tests that expect Approve to be enabled with the panel open (lines 110 and 148) close or accept the review first |
| `tests/e2e/model-lock.spec.ts` | New | Hand marking, undo and Auto disabled during a run and with a review open, each with its sentence as its description and in the message area; Approve disabled in both; approving another document still works; the top bar's controls do not move |
| `docs/designs/auto-mode.md` | Changed | A note at its top: the rules listed in the last table of section 15 of `docs/designs/model-stage.md` are replaced by that design. Here, because this is the first slice that replaces one |

#### S3: the resolver

| File | Change | What and why |
| --- | --- | --- |
| `engine/model/resolver.ts` | Changed | The input `owned`: keys and places. A hit whose key is owned, or that sits at or inside an owned place, is left out. With no `owned` it behaves as today |
| `engine/model/resolver.test.ts` | Changed | A value both stages find; a model hit inside a pattern hit; one that only overlaps a pattern hit, which stays |

#### S4: the download

| File | Change | What and why |
| --- | --- | --- |
| `package.json` | Changed | `typecheck` gains the four new configurations: one each for `fetch-protocol` and `browser-store`, two for `fetch` |
| `.fallowrc.json` | Changed | Zones `fetch-protocol` (may import nothing), `browser-store` (may import `storage`) and `fetch` (may import `fetch-protocol`, `storage` and `browser-store`); `core` and `tests` gain `fetch-protocol`; `host-browser` and `detect-model` gain `browser-store`, and `detect-model` gains `storage`. The download worker cannot import the `model` zone, where a page's, a finding's and the settings' types live. The stored paths leave the exemption list |
| `engine/browser-store/store.ts`, `tsconfig.json`, `README.md` | Moved, New | `writeWhole`, `folderStore` and `privateStore` move in from `engine/host-browser/stores.ts`, unedited, so a worker can use them (T21). The zone's configuration names the browser libraries the code needs, the one that types a folder's `entries()` among them. The slice checks that the two workers' configurations, which compile this file too, name the worker forms of the same |
| `engine/storage/hash.ts` | Moved | `sha256` moves in from `engine/core/hash.ts`, unedited |
| `engine/core/hash.ts` | Changed | Exports again what moved, so nothing that imports it changes |
| `engine/fetch-protocol/messages.ts`, `parse.ts`, `tsconfig.json`, `README.md` | New | The messages of P3, with parsers for a request and a reply. No message has room for a page, a finding or a setting |
| `engine/fetch/fetchWorker.ts` | New | The entry. The only file in `app/` and `engine/` that calls `fetch`. It reads `model-files.json` from the app's own address, opens the private store, and gives `download.ts` what needs the worker's own interfaces: fetching a piece, a timer for the stall, and telling a full disk from another failed write |
| `engine/fetch/download.ts` | New | The steps of TP 11: status, which creates nothing and is "not stored" for a list with no files; agree; download, with the stall time from `model-files.json`; check; remove. It deletes the folders of older models after the marker is written |
| `engine/fetch/tsconfig.json`, `tsconfig.worker.json`, `README.md` | New | As for the model worker |
| `engine/model/errors.ts` | Changed | `downloadErrorCodes` |
| `vite.config.ts` | Changed | A plugin emits `model-files.json` from the spec: the base address, the stall time and each piece's address, size, hash and stored path. `connect-src` gains the host of `base` when it is not the app's own. The preview and dev servers serve `/models/` from `models/published/` in the data folder, and answer "not found" there when the folder is absent, as in `pnpm test` |
| `engine/core/model-store/slice.ts`, `client.ts`, `README.md` | New | The root state of TP 11, and the client that starts the download worker once, keeps it, and turns its replies into changes of that state. Kept alive, the worker's coverage is collected by the browser tests as the other workers' is. It remembers, until the app is reloaded, that a check found every piece right |
| `engine/core/createEngine.ts`, `engine/core/README.md` | Changed | The root gains `model`. At start-up the client asks for the status. Once the stored settings have been read, and whenever they change: if the model is absent, the user has agreed and `auto` asks for the model, the download starts by itself |
| `engine/api/state.ts`, `facade.ts`, `errors.ts` | Changed | `EngineState.model`; `Engine.model.download()` and `remove()`, which is refused with `model-in-use` while the model downloads; the five refusals |
| `engine/core/session/facade.ts`, `facade.test.ts`, `output.test.ts`, `engine/core/library/effects/open.test.ts` | Changed | What the Session's host gives the gate gains the model's state. The three tests build that host or the gate's view; each gives it settings with `auto` as `"patterns"`, so their runs are not refused for want of a model |
| `engine/core/session/gate.ts`, `selectors.ts` | Changed | `run` is refused as TP 13's table says, and `can.run` carries the reason |
| `engine/core/stored/projects.ts` | Changed | `models` joins the names a new project folder may not take |
| `engine/host-browser/workerChannel.ts`, `createBrowserEngine.ts`, `stores.ts` | Changed | `startFetchWorker`. `stores.ts` exports again what moved to `browser-store` |
| `app/App.tsx` | Changed | It alone holds the engine and the root state; it hands the model's state, `model.download` and `model.remove` down |
| `app/ProjectView.tsx`, `TopBar.tsx`, `AutoControls.tsx` | Changed | The button's states of TP 13; opening the question |
| `app/DownloadModelDialog.tsx`, `app/useProjectsFolder.ts` | New, Changed | The question, built on the existing `AskDialog`. "Download" asks the browser to keep the site's storage, with the existing `keepStorage`, which `useProjectsFolder.ts` now exports, then calls `model.download`. "Use patterns only" sets `auto` to `"patterns"` and runs the pattern stage |
| `app/errors.ts`, `app/styles.css` | Changed | The download's sentences; the progress bar |
| `tests/e2e/fakes.ts`, `auto.ts` | Changed | `fakeModelFiles`: replaces `model-files.json`, with a stall time of two seconds, and serves a few small pieces whole, cut short, stalled, or with a wrong byte. `storedModel` (P2) |
| `tests/e2e/model-download.spec.ts` | New | CUJ 1, 14, 17: the question and both answers; the disabled button with its progress; a wrong hash; a cut connection and a stall, then "Download again" fetching only what is missing; a new file list downloading unasked and the old folder deleted; a projects folder opened with no agreement in this browser asks again; the download does not start by itself while the setting is "patterns only"; asking for the status leaves storage empty; a folder named `models` is not listed as a project |
| `tests/e2e/network.spec.ts`, `bundle.spec.ts` | Changed | The network test of TP 14. One download worker script and `model-files.json` in the build |
| `README.md`, `engine/README.md` | Changed | The invariant "no file in `app/` or `engine/` calls `fetch`" becomes "only `engine/fetch/fetchWorker.ts` does, to download the model's pieces, and it is never sent anything from a document"; four lines of `workerChannel.ts` exempt from the zone rules; three zones. `engine/README.md`'s rule "only host-browser and the worker entries use DOM or worker APIs" gains `browser-store` |

#### S5: the model stage of a run, and its panel

| File | Change | What and why |
| --- | --- | --- |
| `engine/core/session/effects/detect.ts` | Changed | A run reads `auto` and `kinds` once. After the pattern stage, and once the findings effect reports its files written, it runs the model stage with the same run id, through the model client. `stop` stops the stage that is running |
| `engine/core/session/effects/findings.ts` | Changed | At the model stage's start it writes the model hits file with the pattern stage's keys and places, and waits until every queued write has landed before it lets the worker start. After each page it writes the file again. At the end it writes the run file and opens the review or sets the notice. On reopening, a hits file with no ending is given the ending "stopped" and its run file is written from it. If it read a page, its review opens. If it read none, the hits file is deleted and the state file is written as dropped for the reason `interrupted`, which shows the notice once, as phase 4's dropped notice does. A stage that failed with no page read reopens as a failed pattern run does today. Accept and Close forget the hits and state files of their own stage and keep the run file |
| `engine/core/stored/projects.ts`, `engine/model/findings.ts` | Changed | A reader change drops a stored model review as it drops the pattern stage's; re-preparation and a changed page text do so in `effects/findings.ts`. The dropped reasons gain `interrupted` |
| `engine/core/session/changes.ts`, `slices/findings.ts`, `slices/detection.ts` | Changed | One new change: a model page's hits were saved |
| `engine/core/session/facade.ts`, `facade.test.ts`, `engine/core/library/effects/open.test.ts` | Changed | The Session's host gains the model client; both tests build that host. Both stages' stored files are read when a project opens. The model client is stopped when the Session closes |
| `engine/core/createEngine.ts`, `engine/core/model-store/client.ts` | Changed | The model client is made from `startModelWorker`. A model stage that ends with `model-missing`, `model-damaged` or `self-test-failed` sends `check`, unless a check already found every piece right since the app was loaded. `model.remove()` is refused with `model-in-use` while a model stage is running |
| `app/Workspace.tsx` | Changed | The panel is shown while any stage's review is open, or while a run that has a model stage is going on the document. A run of the pattern stage alone shows no panel until its review opens, as today |
| `app/StageDots.tsx` | New | The dots of TP 13, with the names of P4 |
| `app/FindingsPanel.tsx`, `FindingRow.tsx`, `useFindings.ts`, `ProjectView.tsx` | Changed | The stage in front, held per document; "found by the model", "strong match" and the type control's description; the status message when a stage becomes ready |
| `app/RunNotices.tsx`, `useMessages.ts`, `errors.ts`, `styles.css` | Changed | One notice per stage; the progress line names the stage; the notices' sentences; the dots |
| `tests/e2e/fakes.ts`, `auto.ts` | Changed | `fakeModel`: answers the model protocol with prepared hits, page by page, and can hold, fail with a code, or die. Helpers for the dots |
| `tests/e2e/model-run.spec.ts` | New | CUJ 2, 6, 7, 12: both stages in order with one run id; the model worker is started only after the pattern stage's files and the model hits file are in storage; Stop during each; another document; a second run refused; "patterns only" starts no model worker |
| `tests/e2e/model-review.spec.ts` | New | CUJ 3, 4, 9, 11: Accept of each stage in either order; the panel stays while the model reads; a value both stages find shows once; a model row's type can be changed; the panel does not switch by itself; the dots by keyboard and by name |
| `tests/e2e/model-stored.spec.ts` | New | CUJ 8, 18: a reload during the model stage; both reviews survive a reload; a stage cut off before any page gives its notice once, and the notice is gone after it is dismissed and the project reopened; the run file holds no text of the document and outlives Accept |
| `tests/e2e/model-failures.spec.ts` | New | CUJ 15 and TP 12: each code; a worker that dies or never starts; a hit outside its page; the pattern stage's review untouched each time; the pieces checked once after a failed self-test |
| `tests/e2e/model-leak.spec.ts` | New | A fake model's hit on a planted name is accepted, the cleaned file is saved, and the outside checker judges that the name is gone. The write path is not changed by this design; this shows a model mark is an ordinary mark to it |
| `tests/e2e/model-lock.spec.ts` | Changed | The lock while the model reads after the pattern stage is accepted |
| `.fallowrc.json` | Changed | The model protocol and the model client leave the list. If A3 has merged, the list is now empty and is removed; the standing entry for `engine/detect-model/**` stays |

#### S6: one undo, and the documents list

| File | Change | What and why |
| --- | --- | --- |
| `engine/core/session/slices/history.ts`, `slices/index.ts` | Changed | An Accept's tag takes the run id and the stage from the change (S2) and holds that stage's counts. When the top step carries the same run id, its tag is widened and no snapshot is pushed (TP 9) |
| `engine/api/state.ts` | Changed | The undo tag of P3 |
| `app/ProjectView.tsx` | Changed | It passes the undo tag to the dialog, by stage, and the documents' detection state to the list |
| `app/UndoFindingsDialog.tsx` | Changed | The counts of each stage the step holds |
| `app/Explorer.tsx`, `app/styles.css` | Changed | A mark on the document with a run going and on one with a review waiting, with the names of P4 |
| `tests/e2e/model-undo.spec.ts` | New | CUJ 5: one undo after both Accepts; redo; the dialog's counts; a reload between the Accepts, and another document's approval between them, each leaving a step for the second stage only |
| `tests/e2e/auto-review.spec.ts` | Changed | Its three tests that read the undo dialog's title (at lines 278, 311 and 486) read its new words |
| `tests/e2e/model-run.spec.ts` | Changed | The documents list's marks (CUJ 7) |

#### S7: the settings section

| File | Change | What and why |
| --- | --- | --- |
| `app/SettingsPanel.tsx`, `TopBar.tsx`, `ProjectView.tsx`, `App.tsx` | Changed | The section "Auto" of P4, with "Remove the model". Settings reach the panel through these three; each passes the two new settings and their change on |
| `tests/e2e/app.ts` | Changed | `openSettings` accepts the tab "Auto" |
| `tests/e2e/top-bar.spec.ts` | Changed | It expects the settings tabs to be exactly "Appearance" and "Patterns" (line 195); now three, with "Auto" last, so its test of the arrow keys between the first two still holds |
| `tests/e2e/model-settings.spec.ts` | New | CUJ 13, 19: a kind switched on reaches `load`; a switch during a run does not change that run; "patterns only" chosen in the panel; with the user agreed and no model stored, changing back to "patterns and the model" starts the download; "Remove the model" empties `models/`, is disabled during a model stage, and the next press asks again |

#### A1: words, prompt, tokenizer, positions

| File | Change | What and why |
| --- | --- | --- |
| `package.json`, `pnpm-lock.yaml` | Changed | `@huggingface/tokenizers` at exactly 0.2.0, under `dependencies` |
| `engine/detect-model/adapters/gliner2/words.ts` | New | The word splitter that matches Python's `\w`, giving each word with its start and end in UTF-16 units |
| `engine/detect-model/adapters/gliner2/prompt.ts` | New | The label list and the words in the library's layout |
| `engine/detect-model/adapters/gliner2/tokens.ts` | New | The one place the tokenizer library is called: the parsed tokenizer files in, the tokens of a word out |
| `engine/detect-model/adapters/gliner2/fixtures/tokenizer.json`, `tokenizer_config.json`, `LICENSE`, `NOTICE` | New | The model's own tokenizer files, 16 MB and a few kilobytes, with the licence text and the authors' notice (T17). The test reads them from disk; nothing imports them |
| `engine/detect-model/adapters/gliner2/parity.fixture.json` | New | Made by `tools/model/reference.py` from `tools/model/texts.json`: for each text, the library's words, positions, tokens, tensors and spans. No text from a real document |
| `engine/detect-model/adapters/gliner2/parity.test.ts` | New | The first tier: words, positions and tokens, compared exactly |
| `engine/tsconfig.test.json` | Changed | Its list of unit tests gains `detect-model` |
| `.fallowrc.json` | Changed | On the list: this slice's three source files |

If the first tier shows the library does not give Python's tokens, the slice
stops and the author decides. The fallback is our own tokenizer in
`tokens.ts`, for what the model's `tokenizer.json` declares: its normaliser,
its pre-tokenizer and its Unigram model with its added tokens. The first
tier is its acceptance test.

#### A2: tensors, graph, decoding; the real model in the worker

| File | Change | What and why |
| --- | --- | --- |
| `engine/model/modelSpec.ts` | Changed | The `files` that `tools/model/publish.py` printed, for the pieces it wrote into the data folder in the same run |
| `engine/detect-model/adapters/gliner2/tensors.ts` | New | The graph's inputs from the tokens |
| `engine/detect-model/adapters/gliner2/decode.ts` | New | The count gate, the probabilities, the floor, the map from words back to positions, and the removal of overlaps per label |
| `engine/detect-model/adapters/gliner2/gliner2.ts` | New | Steps 2 to 10 of TP 6 for one window, given a function that runs the graph |
| `engine/detect-model/modelWorker.ts` | Changed | Steps 2 and 3 of loading: opens the pieces at their stored paths through the store of `browser-store`, reads each straight into one buffer per file, and makes the session and the tokenizer. Until A3 it then answers `failed` with `self-test-failed`: there is no self-test to pass yet |
| `engine/detect-model/adapters/gliner2/parity.test.ts` | Changed | The first tier gains the tensors |
| `engine/detect-model/adapters/gliner2/parity.model.test.ts` | New | The second tier, under Node, with the model file from the data folder. It runs only when the variable `PARITY` is set, and fails, saying what is missing, when the file is not there |
| `package.json` | Changed | The script `parity` sets `PARITY` and runs the second tier |
| `.fallowrc.json` | Changed | On the list: this slice's three source files. `tokens.ts` leaves it, since the worker now uses it |

#### A3: windows, guards, self-test, rules, hits

| File | Change | What and why |
| --- | --- | --- |
| `engine/detect-model/adapters/gliner2/windows.ts` | New | Step 1: lines packed into windows by the adapter's own token count |
| `engine/detect-model/adapters/gliner2/gliner2.ts` | Changed | The whole adapter: a page's string in, spans out |
| `engine/detect-model/adapter.ts` | New | The adapter's one-function interface, and the adapter the spec names |
| `engine/detect-model/guards.ts`, `rules.ts`, `hits.ts`, `selfTest.ts`, `handler.ts` | New | The guards with their count; the six rules in the order of TP 5; a span to a `Hit`; the self-test; the handler that answers `load` and `page` |
| `engine/detect-model/modelWorker.ts` | Changed | Hands the session to the handler. The real worker now reads pages |
| `engine/model/modelSpec.ts` | Changed | The self-test's text and expected spans, from `tools/model/reference.py` |
| `engine/detect-model/pipeline.test.ts` | New | With the real cutting and a stand-in for the graph. Windows: lines packed to the limit; a line longer than a window cut at a space, and one with no space cut at the limit. Guards: an edge inside a word; a span with no letter or digit. Rules: a kind switched off; each threshold; a span inside a longer one of its kind; address parts joined across a comma and across one line end, and not across two; a country alone, and a country joined; strong at 0.9. Hits: the text read from the page; the kind's type; the label as the rule. Self-test: passes; fails when an expected span is missing or has moved |
| `engine/detect-model/README.md` | Changed | The pipeline, the ten steps with what each must match in the library, and how to add an adapter |
| `.fallowrc.json` | Changed | The files of A1 and A2 leave the list. If S5 has merged, the list is now empty and is removed; the standing entry for `engine/detect-model/**` stays |

#### A4: the third parity tier

| File | Change | What and why |
| --- | --- | --- |
| `playwright.parity.config.ts` | New | A second Playwright configuration over `tests/parity/`. The default configuration's folder is `tests/e2e/`, so `pnpm test` never runs it |
| `tests/parity/pipeline.spec.ts` | New | Opens each of the 106 documents in the built app, with the universal, US, India and finance packs chosen, as the spike ran, and with the four kinds the rows file covers switched on. It downloads the real model from the preview server, runs Auto, reads the stored model hits, and leaves out what the pattern stage owns with the app's own resolver from the `model` zone, as the panel does. It compares the result with the rows file by the rule of TP 14, and writes the list of differences into the data folder. It imports nothing from the model worker |
| `tests/parity/README.md` | New | What must be in the data folder and how it gets there: the published pieces from `tools/model/publish.py`; the 106 filled documents and the rows file, `runs/settled-rows.jsonl` (one row a line: document, page, mark type, start, end, for Person, Address, Company and Tax ID, the four kinds then on by default, after every rule and the pattern filter), both made on the spike's branch at `aaaf2b3` with the tools and the commands this README names. Neither the model nor the documents enter the repository |
| `package.json`, `.fallowrc.json` | Changed | The script `parity` also runs `playwright test -c playwright.parity.config.ts`. If the audit reports the two new files as unused, they are named as entries, as the tools' are |

The list of differences is attached to A4's pull request. The author reads
it; a difference is not a failure of the phase (G28).

### P6. Files that do not change

Every file under `engine/detect/`, the compiled packs and `tools/packs/`
(G22); `engine/pdf/`, because this design does not change how a cleaned file
is written; `tests/oracle/`, the outside checker, which shares no code with
the app. `docs/PRD.md`, `docs/HLD.md` and `docs/Implementation-Plan.md` are
not edited in the repository; appendix A lists what changes in them.

### Verification Plan

**Every change, automatically:** `pnpm test`, as in P2.

**By goal.** A name ending in `.spec.ts` is a browser test in `tests/e2e/`.

| Goal | Shown by |
| --- | --- |
| G1, G2 | `parity.test.ts` (the prompt holds the 43 labels); `model-run.spec.ts` (a second stage in the run) |
| G3, G4 | `pipeline.test.ts` (kinds on and thresholds); `model-settings.spec.ts` |
| G5, G6 | `resolver.test.ts` (rules 1, 2, 5); `pipeline.test.ts` (rules 3 and 4, the join); `model-review.spec.ts` for what the panel then shows of a value both stages find |
| G7 | `marking.spec.ts` (the five types); `standIns.test.ts`; `pipeline.test.ts` (a hit carries its kind's type); `model-leak.spec.ts` (a mark made from a model hit keeps the hit's type and is removed) |
| G8 | `pipeline.test.ts`; `model-review.spec.ts` (a strong row says so) |
| G9, G10, G11 | `model-review.spec.ts` |
| G12 | `model-undo.spec.ts` |
| G13 | `model-lock.spec.ts`; `auto-review.spec.ts` (Approve disabled) |
| G14 | `model-run.spec.ts` |
| G15, G16 | `model-run.spec.ts` (Stop); `model-stored.spec.ts` |
| G17 | `model-settings.spec.ts`; `project.test.ts` |
| G18 | `model-run.spec.ts` (the model worker starts after the pattern stage's files are stored; no model worker is left when the stage has ended) |
| G19 | `pipeline.test.ts` (windows); `model-failures.spec.ts` (`inference-failed` keeps the pages before) |
| G20 | `parity.test.ts` in every run; `parity.model.test.ts` on demand, its result written into A2's pull request |
| G21 | `parity.test.ts` (positions); `pipeline.test.ts` (the guard, the self-test); `model-failures.spec.ts` (`self-test-failed`) |
| G22 | No file under `engine/detect/` is in any slice's table. The phase 4 browser tests run with "patterns only" and pass with the changes the slice tables name |
| G23 | `model-download.spec.ts`, with the real download worker; `model-settings.spec.ts` (removing the model) |
| G24 | `model-download.spec.ts` |
| G25 | `network.spec.ts`; the zone rules, under which `engine/fetch` imports only its own protocol, `storage` and `browser-store` |
| G26 | `model-runtime.spec.ts` (the page is cross-origin isolated and the runtime has its threads) |
| G27 | `tools/model/tests/`; the tools are run to make the committed parity file |
| G28 | The rows above for its first and fourth conditions and for the committed half of its second; `pnpm parity` for the rest of the second and for the third |

**On demand:** `pnpm parity`, which needs the data folder.

**By hand, once.** These do not decide whether the phase is done (G28). The
author does them to see the model run for real.

1.  With a fresh browser profile and the preview server serving the real
    pieces: press Auto, choose "Download", close the tab when the progress
    is about half, open the app again, and see the download continue from
    where it was and finish.
2.  Run Auto on one real file of about 100 pages and watch the model stage
    to its end. Read the tab's memory while the model loads and while it
    runs, and write both into the pull request of A4.
3.  Go through a model stage's review by keyboard alone and with a screen
    reader: the dots, the status message, the disabled controls' sentences.

**What this plan does not prove.**

*   Accuracy on real documents, and anything on a second machine.
*   Speed inside a worker; and memory there, beyond the one reading of the
    second by-hand check.
*   A machine that cannot hold the model: CUJ 18 is tested with a fake
    worker that is cut off, not with a real crash.
*   Threads on the production address, which depends on a host that sends
    the two headers.
*   A download from another address, with the header it needs, until a host
    is chosen.
*   That the real adapter runs in the browser, between parity runs: in
    `pnpm test` the browser's model worker is a fake past the probe, and the
    adapter is run under Node. P2 says when `pnpm parity` is run.
*   That the dots meet the size and contrast that WCAG 2.2 level AA asks:
    the tests check their names and the keyboard; the third by-hand check
    covers the rest.

## Appendix C: One review for a run

The author tested the built phase by hand on 11 December 2026. Two reviews
for one run, each with its own Accept, and two dots to move between them,
were hard to use. The author decided: one panel, a section per stage, one
Accept and one Close. This appendix says what that changes. Where it differs
from the text before it, this appendix holds; the sections it replaces are
named, and are not rewritten.

### C1. Decisions

| # | Decision | Decided by |
| --- | --- | --- |
| C-1 | A run has one findings review: one panel with a section for each stage, one Accept and one Close. This replaces G9 and G10, the dots of section 13, and the rejection of alternatives 16 and 22 | author, 11 Dec, after testing (option A of three drawings) |
| C-2 | Accept can be pressed once the run has ended, whether it finished, was stopped or failed. To accept sooner, the user stops the run | author, 11 Dec |
| C-3 | Close waits for the end of the run as Accept does | proposed by the planning session; confirmed by the author, 11 Dec |
| C-4 | Inside the engine the stages stay apart: each keeps its own hits, state and run files, and its own review in the state. Only the two commands that end a review, and the app, treat them as one | proposed by the planning session; confirmed by the author, 11 Dec |
| C-5 | One Accept is one change, so it is one undo step with no joining. T4 and section 9's joining go, and with them the two cases in which one undo did not cover a run | follows from C-1 |
| C-6 | A model row no longer says "found by the model": its section says so. It still says "strong match" when it is | proposed by the planning session; confirmed by the author, 11 Dec |
| C-7 | The control that ticks or unticks every row acts on the whole panel | proposed by the planning session; confirmed by the author, 11 Dec |

### C2. What the user sees

*   **When the panel shows** is unchanged: while a run that has a model stage
    is going on the document, or while a review is open on it. A run of the
    pattern stage alone shows the panel when its review opens, with no
    section headers, as in phase 4.
*   **The heading** is "Findings", with the number of rows beside it: "5 so
    far" while the run is going, "23 findings" once it has ended.
*   **Two sections,** "Patterns" first, then "Model". Each has a header line
    that says where its stage is; C5 has the words. The header takes the
    place of the stage's dot.
*   **Pattern rows** appear when the pattern stage ends and do not move after
    that. **Model rows** are added to the model section as each page is read,
    in the order of the document. *Since 2026-12-19 each section's rows sit
    under a heading per type, in that order within each type
    ([panels-and-page.md](./panels-and-page.md), section 1).*
*   **Rows can be worked on while the run is going,** in either section: tick
    and untick, change a type, move an edge. Only Accept and Close wait.
    *Since 2026-12-19 each of those is a step that undo and redo take back
    and put back ([review-undo.md](./review-undo.md)).*
*   **A stage's notice** sits in its own section, under the header: the pages
    it did not read, or that it could not be used.
*   **One Close and one Accept,** at the foot of the panel. While the run is
    going both are disabled; their description for a screen reader, and their
    hover text, say why. Accept asks once, with the number of ticked rows of
    both sections.
*   **When nothing is found.** If neither stage finds anything, no review
    opens and the existing "found nothing" line is shown. If one stage finds
    nothing and the other something, the empty stage's header says "nothing
    found".
*   **After a reload** during a run, no run starts by itself, as today. The
    review opens with both sections: the pattern rows, the model rows of the
    pages it had read, and the model's notice for the pages it had not. Since
    no run is going, Accept and Close can be pressed.

### C3. What changes underneath

*   **Two commands lose their stage.** `findings.confirm(document)` makes the
    marks and the rejected values of every open review of the document, in
    one change, and ends them. `findings.close(document)` ends them and keeps
    nothing. Both are refused with `busy-detecting` while a run is going on
    the document. The commands that act on a row (tick, type, edges) keep
    their stage: a row belongs to a stage's review.
*   **`can.confirm` and `can.close`** in a document's detection state become
    one true or false each.
*   **One undo step.** The change that confirms carries the run's id and the
    counts of both stages. The history slice pushes one snapshot for it. The
    widening of the top step's tag (slice S6) is removed, and the undo tag
    holds one pair of counts for the Accept.
*   **The lock** refuses what it refused: hand marking, undo, a new run and
    approval, while a run is going on the document or a review is open on it.
    *Since 2026-12-19 undo and redo act on the review's own steps while it is
    open, and the lock refuses the undo of the marks only
    ([review-undo.md](./review-undo.md)). Since 2026-12-23 the lock refuses a
    new run and approval only; undo stops at the start of the run
    ([mark-during-review.md](./mark-during-review.md)).*
*   **What stays as it is** (C-4): the files of each stage, the model hits
    file's `owned` and the resolver's use of it (T6), the order "files on
    disk, then the model worker" (T24), a stored review kept when the model
    changes (T22), the dropped reasons, and everything inside both workers.
    A value unticked in either section becomes a rejected value at Accept, as
    today. Since 19 Dec 2026 a later run offers it again, unticked ([auto-mode.md](./auto-mode.md), D18).

### C4. What this replaces

| Before | Now |
| --- | --- |
| G9: two dots, and the user chooses the stage in front | Two sections in one list; nothing to choose |
| G10: an Accept per stage, in either order | One Accept, after the run has ended (C-2) |
| G12, T4 and section 9: the second Accept joins the first one's undo step | One Accept, one step (C-5) |
| CUJ 3: accepting the pattern stage while the model reads | Gone. The pattern rows can be worked on while the model reads; to make marks sooner the user stops the run |
| CUJ 4: reviewing the model stage behind its dot | The model's rows are the second section of the same list |
| CUJ 5: one undo after both Accepts, and its two exceptions | One undo after the one Accept; no exception |
| CUJ 8: a reload during a run leaves the model's review behind its dot | The review opens with both sections (C2) |
| Section 13: the dots, the stage in front, the heading per stage | The section headers of C5; `StageDots` goes |
| The status message "Model findings are ready" | Gone with the dots; a screen reader is still told when the run ends and how many findings there are |

### C5. Wording

These replace the rows "Dot, pattern stage", "Dot, model stage", "Findings
panel, its heading" and "A model row" of P4.

| Where | Words |
| --- | --- |
| Panel heading | "Findings", with "5 so far" while the run is going and "23 findings" after |
| Patterns header | "Patterns · searching page 3 of 30"; "Patterns · 9"; "Patterns · nothing found" |
| Model header | "Model · waiting"; "Model · starting"; "Model · reading page 12 of 30"; "Model · 14"; "Model · nothing found" |
| A model row | "strong match" when it is; nothing otherwise |
| Accept and Close while the run is going, as description and hover text | Auto is still running. Wait for it to finish, or press Stop. |
| Accept, the question | "Accept 23 findings?", the ticked rows of both sections; "Accept with nothing ticked?" as today |
| Told to a screen reader when the run ends | Auto has finished: 23 findings to review. |

### C6. The slice

One slice, R1, after the slice of small changes from the same feedback has
merged (it edits `app/useMessages.ts`, `app/errors.ts` and
`app/UndoFindingsDialog.tsx`, which R1 also touches).

| File | Change | What and why |
| --- | --- | --- |
| `engine/api/facade.ts`, `engine/api/state.ts` | Changed | `findings.confirm` and `findings.close` without a stage; `can.confirm` and `can.close` as one value each; the undo tag with one pair of counts |
| `engine/core/session/facade.ts`, `gate.ts`, `changes.ts` | Changed | The two commands act on every open review of the document; both refused while a run is going on it |
| `engine/core/session/effects/findings.ts` | Changed | Confirming and closing forget the files of every stage whose review was open, in one step |
| `engine/core/session/slices/findings.ts`, `history.ts`, `index.ts` | Changed | One change ends both reviews; the joining of S6 is removed |
| `app/FindingsPanel.tsx`, `app/useFindings.ts`, `app/FindingRow.tsx` | Changed | One list with two sections and their headers; the stage in front goes; one Close and one Accept |
| `app/StageDots.tsx` | Removed | Replaced by the section headers |
| `app/RunNotices.tsx`, `app/useMessages.ts`, `app/errors.ts` | Changed | A stage's notice inside its section; the sentence for Accept and Close during a run; what a screen reader is told at the end of a run |
| `app/ConfirmFindingsDialog.tsx`, `app/CloseFindingsDialog.tsx`, `app/UndoFindingsDialog.tsx` | Changed | One count for the review |
| `tests/e2e/auto.ts` | Changed | The helpers that press a dot or accept a stage: the sections, and one Accept |
| `tests/e2e/model-review.spec.ts`, `model-run.spec.ts`, `model-stored.spec.ts`, `model-failures.spec.ts`, `model-leak.spec.ts`, `model-settings.spec.ts` | Changed | The sections for the dots; one Accept for two |
| `tests/e2e/model-lock.spec.ts` | Changed | Accept and Close refused while the model reads; rows can still be ticked then; the test of accepting the pattern stage during the model stage goes |
| `tests/e2e/model-undo.spec.ts` | Changed | One undo after the one Accept, and redo; the tests of a reload and of another document's approval between two Accepts go |
| `tests/parity/pipeline.spec.ts` | Changed | Only if it uses a helper that changes: it reads stored hits and presses neither Accept |

The phase 4 tests in `tests/e2e/auto-review.spec.ts` run the pattern stage
alone and should pass with no change beyond a helper's new shape. No file
under `engine/detect/`, `engine/detect-model/`, `engine/pdf/` or
`tests/oracle/` changes. The write path is not changed: `model-leak.spec.ts`
still has the outside checker judge that a mark made from a model row is
removed.

### C7. What this appendix does not settle

*   **Findings that are wrong, and a value that is missed.** In the same test
    the model offered three form box numbers as postcodes, and neither stage
    found the social security number of a W-2: the pattern rule needs its
    label within 40 characters before the number, and the form's text puts
    the number after another box's label. The author has put work on both
    on hold.

## Appendix D: The download's progress

The owner tested the app on 19 December 2026: "Need to improve the Download
model experience, it just says percentage done, not ETA, no speed and
Downloading info in the button is not a good UI." Shown three places for the
progress and the choices below as drawings, the owner chose them. Where this
appendix differs from the text before it, it holds; the parts it replaces
are named in D4, and are not rewritten.

### D1. Decisions

| # | Decision | Decided by |
| --- | --- | --- |
| D-1 | The download's progress lives in a popover under the Auto button, not in the button (of three: a card in the notification area, a strip under the top bar, a popover) | owner, 19 Dec |
| D-2 | While the model downloads, the button reads "Auto", with a line along its bottom edge that grows with the download, as a run draws its pages. It is enabled: a press opens the popover | owner, 19 Dec |
| D-3 | The popover opens by itself when the user agrees to the download, and closes on Escape or a click elsewhere; the Auto button opens it again. A download that starts by itself, after a reload or for a new list of pieces, opens nothing | owner, 19 Dec |
| D-4 | The popover shows the megabytes done of all, the speed and the time left. No percentage | owner, 19 Dec |
| D-5 | The download worker also reports the bytes of a piece as they arrive, at most four times a second, so the numbers move on a slow line between the 8 MB pieces. No request is added: it is a message from the worker to the engine | owner, 19 Dec |
| D-6 | After a failure the button reads "Download failed", and a press opens the popover with the reason, what the download kept, and Download again. The dialog no longer asks after a failure | owner, 19 Dec |
| D-7 | A download that goes on from pieces stored earlier says nothing of that: the popover shows the megabytes done, and the speed counts only the bytes fetched since it started | owner, 19 Dec |
| D-8 | When the download ends, the popover, if open, says "The model is ready.", and the notification area shows the same as a success message that goes by itself | owner, 19 Dec |
| D-9 | A screen reader is told, by a visually hidden live region beside the Auto button, that the download started, each quarter of it, and that it failed; that it ended is the success message, which is read out. The bar's own value is not a live region | this design |
| D-10 | While the model downloads or its download failed, a press of the Auto button opens the popover whatever tab is in front, as the popover runs nothing | this design |
| D-11 | The download's bytes never change the engine's state, whose every change re-renders the whole app. `ModelState`'s `downloading` holds no bytes, and the state changes only as the download starts, fails or ends. The bytes are told apart (`Engine.model.progress`), and only the popover's numbers, the line along the Auto button and the screen reader's live region read them. The first build put them in the state, which re-rendered the whole app up to four times a second for the whole download; the owner: "That is really bad implementation then. I did not approve it." A second build still changed the state once for each piece stored; the owner: "Even this shall not happen" | owner, 19 Dec |
| D-12 | With no document open, the Auto button still opens the popover while the model downloads or its download failed. Once the model is stored it is disabled, as before. With no document open, the download shows there only while the settings ask for the model, as a document's run decides it (this design) | owner, 19 Dec |

### D2. What the user sees

*   **The popover** is titled "Downloading the model". Under the title, a
    bar (a progress bar to a screen reader, its value "312 of 665 MB"), then
    one line: "312 of 665 MB · 4.2 MB/s · about 1 min left". For its first
    three seconds, and while nothing has arrived, the line reads "312 of
    665 MB · Working out time left…".
*   **The speed** is the bytes that arrived from the oldest report of the
    last 20 seconds until now, worked out again each second, so a download
    that receives nothing slows down until it stalls. It starts from the
    worker's first report of bytes, so the pieces stored before a download
    goes on are not counted as fetched. It is in MB/s from one megabyte a second up, and in
    KB/s below. **The time left** is the bytes left at that speed: "less
    than a minute left", "about 12 min left", "about 1 h 20 min left".
    Megabytes are millions of bytes, as the download question's size is.
*   **After a failure** the popover's title is the failure's first sentence,
    as the dialog's was ("The model could not be downloaded.", or "There is
    not enough space to keep the model."). Then, when some pieces but not
    all were stored,
    "312 of 665 MB are kept; downloading again fetches the rest."; then the
    rest of the failure's text; then Download again, which starts the
    download in the same popover.
*   **How steady the numbers are.** The worker reports at most four times a
    second while bytes arrive, and once more as each piece is stored. Over
    20 seconds that is up to 80 readings, so the speed holds steady on a
    steady line and follows a changing one within seconds.

### D3. What changes underneath

*   `engine/fetch/fetchWorker.ts` tells `download.ts` the bytes of a piece
    received so far, at most every 250 ms. `download.ts` reports them as
    `progress`, `done` being the bytes stored and those received, and again
    after each piece stored. A failed download's reply carries `kept`: the
    bytes stored, which the next download does not fetch again, of all.
*   The download client (`engine/core/model-store/client.ts`) keeps the
    latest report apart from the engine's state, as
    `Engine.model.progress()`, with `subscribeProgress` (D-11).
    `ModelState`'s `downloading` holds no bytes: the state changes as the
    download starts, and again when it ends or fails.
*   `ModelState`'s `failed` carries the same `kept`, when the download
    itself failed. A worker that stops carries none.
*   The app works the speed out from the progress it sees, with the page's
    clock (`app/ModelDownload.tsx`). Nothing new is stored. The popover's
    numbers and the line along the Auto button subscribe to
    `Engine.model.progress`; nothing else does.

### D4. What this replaces

| Before | Now |
| --- | --- |
| G24: while the model downloads, the Auto button is disabled and shows the progress | It reads "Auto" with a line along its bottom edge, and opens the popover (D-1, D-2) |
| Section 13, the row `downloading`: "Disabled; 'Downloading 43%' as text on a progress bar" | "Auto", enabled, with the line; a press opens the popover |
| Section 13, the row `failed`: a press offers to download again | A press opens the popover, which offers to download again (D-6) |
| CUJ 14: pressing the button offers to download again | The popover offers it, and says what was kept |
| Section 11: progress after each piece | Also while a piece arrives (D-5) |
| Section 11's table: `downloading`, with bytes done and bytes in all | `downloading` alone; the bytes are `Engine.model.progress` (D-11) |

### D5. Wording

| Where | Words |
| --- | --- |
| The popover's title | Downloading the model |
| The popover's line | "312 of 665 MB · 4.2 MB/s · about 1 min left"; "312 of 665 MB · Working out time left…" |
| What a failed download kept | 312 of 665 MB are kept; downloading again fetches the rest. |
| The Auto button's description and hover text while the model downloads | The model is downloading. |
| When it ends: the popover, and the success message | The model is ready. |
| Told to a screen reader | "The model is downloading."; "A quarter of the model is downloaded."; "Half of the model is downloaded."; "Three quarters of the model are downloaded."; the failure's title |
