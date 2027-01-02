# One value merge across files

*   **Author:** Sahil Chaddha
*   **Status:** Built. Reviewed by two reviewers, agreed by the owner on 1 January 2027, and changed on 2 January after the
    owner tried it. Slice 5 of [text-documents.md](./text-documents.md). Section 8 has the decisions.
*   **Date:** 2027-01-01

A client is "Rajesh Sharma" in an approved Form 16 and "SHARMA RAJESH KUMAR" in the notice under review. Today they get two
stand-ins, `PERSON_1` and `PERSON_3`, and an AI tool given both files may take them for two people. This design lets the user
merge them from the notice, and makes every merge hold for the whole project. Terms are those of
[phased-workbench.md](./phased-workbench.md), section 5.

Nothing here changes what is hidden, only which stand-in is written and how the lists show it. The app still never joins
names by itself.

## 1. What the user does

1.  "Merge with…" in a row's menu, or Cmd-click, picks a value, as today. The pill says "1 picked. Pick more here or look in",
    with a button **Other files**.
2.  The button opens a list with a search field. Each line has a value, and under it its file and its number of places:
    "Form 16 2025-26.pdf · 3 places". A value in several files names the first and says "and 2 more files". The type stands
    first where it is not the type of the value picked. A value merged already is one line, and its search finds every spelling.
3.  A press picks a line, or takes it out, and the list stays open, so that several can be picked. The pill then says "2 picked, in 2 files", with **Merge…**, which always opens the
    card. Values of this file can still be clicked, and **Other files** stays, so a third can be added from either.
4.  The card has the One value merge alone, with every spelling and its file. **Any spelling can be picked as the main one.** Fill
    merge and Concatenate merge join text on one page, so they are left out, with no word about it.
5.  **The merge shows in every file** of the project where one of its spellings stands, in review or approved: one row, named by
    the main spelling, "also SHARMA RAJESH KUMAR", "One value merge". It names no file. Main spelling and Split are in
    the row's menu in every file in review, and hold for all files.

**The button shows** in Redact and in Pseudonymise, whenever the project has another file. Where this file lists all that the others hide, the list
says "The other files hide nothing else."; a button that came and went read as broken. In Redact the card names no stand-in, and no
file that keeps another; the merge borrows one all the same, for when a file is pseudonymised.

**What the list holds:** every value that another file of the project hides now, in review or approved, a ticked finding too. Not
there: a part of an image, a value this file lists itself, which is clicked here, and a Redacted value, which has no
stand-in.

**Its order:** the values most like the one picked come first: those that read alike (`spellings.ts`), then by how many words
they share, in any order and whatever the case; of two as alike, the one of the same type. So "Sunita Sharma" comes after
"Rajesh Sharma", and is only listed. The rest of its type follow from A to Z. The search looks through all types.

**A father and a son.** Say "R. Sharma" is one value with "Rajesh Sharma" in the father's notice. The son's notice then shows
"Rajesh Sharma, also R. Sharma", so the user sees the father before they merge anything there. To make "R. Sharma" the son's,
they split it first. The same text is one person in the whole project, as it has one stand-in.

## 2. Which stand-in a merge gets

**A stand-in that has gone out in an approved file is borrowed, whichever spelling is the main one.** So `PERSON_1` stays in the
approved Form 16 and goes into the notice, and the Form 16 needs no new version.

A value has gone out when an approved file's pseudonymised file was made with the stand-in that value is written with by itself. Those
files list their stand-ins (`pseudonymised.json`), and the app reads the lists as the project opens.

| Among the merged values | The stand-in |
| --- | --- |
| None has gone out | That of the main spelling: the one it has, or a new one |
| One stand-in has gone out | That one |
| Several different ones have | The one given first. The card says "Bank statement.pdf keeps COMPANY_2 until a new version." |
| A value joins the merge later | The same, over all of them |

*   **Restore writes the main spelling** for a merge's stand-in, also in a reply to a file sent before the merge. This is the one
    change to "a stand-in restores to the text it was given for", and the owner's choice. Every other stand-in, also one that a merged value
    had before, restores as it did.
*   **A new version is offered** only where a file keeps another stand-in: after the merge a message says "Bank statement.pdf still says
    COMPANY_2.", with **New version**, which starts one and opens the file. Anywhere else the approved files say the right stand-in already.
*   **The approved file says so itself,** for as long as it holds: over its values stands "Version 1 is outdated" with **New
    version**, and the document list has "Outdated" beside "Approved". The words give no reason, as later there can be others. It shows in Redact too, since the file has gone out. It holds for
    any stand-in the file has that its next version would not: after a merge, a split, or a link in the Stand-ins tab.
*   The borrowed stand-in brings its type, and the card doesn't ask for one. If a value picked in this file is Redacted, it does, as
    today: borrowing never makes a Redacted value restorable.
*   Changing the type of a merged row stays the user's choice: it then gets that type's stand-in.

## 3. Where a merge is kept

**In `oneValues` of the file it was made in,** as every One value merge is. A spelling of another file is a row in it with no place
here. So Undo, Discard draft and versions work as they do, and no file writes into another.

**It holds for every file.** Each entry has a number, `at`, one more than any in the project. What holds in a file is worked out from
the entries of all files, the later over the earlier (`acrossFiles.ts:sharedValues`): one that has a spelling again takes it, and leaves
nothing of the merge it was in.

*   **Main spelling** and a merge with a further value are new entries, in the file the user is in.
*   **Split** takes the file's own entry away. Where an entry of another file would still hold the spellings together, it adds one for each
    spelling with that row alone: "this value is by itself". Undo takes those away, and the merge holds again.
*   An entry made before they were numbered holds by the order of the files, the file's own last.
*   A merge typed Redacted holds in its own file alone.
*   `standIn` names the row whose stand-in is borrowed, where that is not the main one.
*   Both fields are optional, so projects made before open as they are. An earlier release ignores them.

Not as a link in the table of stand-ins: a link is outside Undo, and would stay when the merge is undone.

## 4. What changes in other files

| What | Happens |
| --- | --- |
| An approved file whose pseudonymised file is made | The file never changes. Its list shows the merge |
| An approved file whose pseudonymised file is not made yet | It is made with the merges as they are then |
| A file in review | Its rows of the merge show as one. No tick or type changes. Its next preview writes the shared stand-in |
| A file that the gate asks | One question for the value, as today. Hide hides its spellings there |
| A preview kept from before | Is not shown again: it is made anew |
| Undo in the file that merged or split | Takes that back for every file. Files already made stay |
| Undo in another file | Does not touch the merge |
| The row is removed from the file that merged | The merge holds for the other files |
| The file the other spelling came from is removed | The merge stays, with its stand-in |
| The file that holds the merge is removed | The merge goes with it |

## 5. The Stand-ins tab

*   `PERSON_1` lists every spelling, the main one first. A merge has no "Split off" in the tab, as today, and nothing in its place: it is
    split in the row of any file in review.
*   An approved file counts with the stand-ins its kept file has. So `COMPANY_2` keeps its row, and its hover on the page, while
    the bank statement says it.
*   The tab's own One value merge stays as it is, with its "Split off". There the user names the stand-in to keep.

## 6. Code

| File | What |
| --- | --- |
| `engine/model/acrossFiles.ts` | What holds in a file, the borrowed stand-in, what a record restores to, and the values of other files |
| `engine/model/oneValues.ts` | `standIn` and `at`; `mainSpelling`, what a value is written as |
| `engine/core/session/effects/shape.ts` | Merge, Main spelling and Split as new entries |
| `engine/core/session/effects/acrossFiles.ts` | `review.elsewhere` and `review.standInsOf`; the stand-ins that have gone out |
| `engine/core/session/selectors.ts`, `effects/standIns.ts`, `restore.ts`, `rows.ts`, `shaping.ts`, `removals.ts` | Read what holds, not the file's own entries |
| `app/useMerging.ts`, `MergeCard.tsx`, `OtherFiles.tsx`, `useMessages.ts` | The list, the card and the offer of a new version |

## 7. Tests and accepted risks

`tests/e2e/merge-across-files.spec.ts` drives all of this in the browser, and the outside checker judges the files it sends out.

| Risk | Answer |
| --- | --- |
| A merge split after files went out: `PERSON_1` stood for both names there | Accepted. It then restores to the text it was given for |
| The file that holds the merge is removed after another file went out with it | Accepted: a later version of that one writes its own stand-in |
| An approved file is removed, so the app no longer knows its stand-ins went out | Accepted: merges made before keep them |
| A name merged in one file means another person in a second file | Accepted: the same text has one stand-in in the whole project, and the second file shows the merge |
| The edges of a merged place are moved in one file | That file's entry has the new text; a file that still has the old one shows it by itself |

## 8. Decisions

**The owner's, on 1 January 2027:** merges carry over to other files; a merge across files starts from "Merge with…"; no
question "Same person as…?"; the list in the card, not picks that stay while files are switched; the pill's words; no line about
Fill and Concatenate merge; file and places only in the list; no file named in the merged row or in the Stand-ins tab; no line when
nothing is alike; an approved file's stand-in is borrowed rather than changed.

**The owner's, on 2 January 2027, after trying it:** any spelling can be the main one, and the stand-in that went out is kept
whichever it is; Restore writes the main spelling; the merge shows in every file, in review and approved, and is split from any file in
review; a new version is offered where an approved file keeps another stand-in; **Other files** shows in Redact too; an approved file that
keeps another stand-in says so itself, in the file and in the document list; the list of other files stays open while values are picked,
and its button shows also when there is nothing in it.

**Proposed here, which the owner accepted with the design**

| Proposal | Instead of |
| --- | --- |
| One line in the card where another file keeps another stand-in | No word: the user would send two stand-ins for one person and not know |
| Merges of files still in review hold too | Approved ones only: a file sent meanwhile would go out with a second stand-in |
| The list holds every value, not names alone, those of the same type first | Persons and companies only |

## 9. Alternatives

| Alternative | Why not |
| --- | --- |
| A naming scheme that keeps the spelling: `PERSON_1A` and `PERSON_1B` | Restore would bring back each spelling, but an AI tool may still read two people, or write `PERSON_1` alone; and two files out as `PERSON_1` and `PERSON_7` are no better off |
| A line in the file, "PERSON_7 is PERSON_1" | Adds text of ours to a client's document |
| A link in the table for every merge | Undo and Split would have to change the table as well |
| A copy of the merge in every file | Undo and Split would have to change every copy |
| Put merges together wherever they share a spelling | Joins a father and a son through "R. Sharma", with nobody told |
| The lists of other files left as they are (built first) | The owner saw no effect of the merge there |
