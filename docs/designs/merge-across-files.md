# One value merge across files

*   **Author:** Sahil Chaddha
*   **Status:** Built, after a review by two reviewers and the owner's yes on 1 January 2027. Slice 5 of [text-documents.md](./text-documents.md). Section 8 says
    what the owner decided and what is proposed here.
*   **Date:** 2027-01-01

A client is "Rajesh Sharma" in an approved Form 16 and "SHARMA RAJESH KUMAR" in the notice under review. Today they get two
stand-ins, `PERSON_1` and `PERSON_3`, and an AI tool given both files may take them for two people. This design lets the user
merge them from the notice, and makes every merge hold for the whole project. Terms are those of
[phased-workbench.md](./phased-workbench.md), section 5.

Nothing here changes what is hidden, only which stand-in is written. The app still never joins names by itself.

## 1. What the user does

1.  "Merge with…" in a row's menu, or Cmd-click, picks a value, as today. The pill says "1 picked. Pick more here or look in",
    with a button **Other files**.
2.  The button opens a list with a search field. Each line has a value, and under it its file and its number of places:
    "Form 16 2025-26.pdf · 3 places". A value in several files names the first and says "and 2 more files". The type stands
    first where it is not the type of the value picked.
3.  A press picks a line, or takes it out. The pill then says "2 picked, in 2 files", with **Merge…**, which always opens the
    card. Values of this file can still be clicked, and **Other files** stays, so a third can be added from either.
4.  The card has the One value merge alone. Fill merge and Concatenate merge join text on one page, so they are left out, with
    no word about it.
5.  The merged row looks as it does today: the main spelling, "also SHARMA RAJESH KUMAR", "One value merge". It names no file.

**The button shows** in Pseudonymise, when another file hides something. In Redact no stand-in is written, so a merge across files
would do nothing.

**What the list holds:** every value that another file of the project hides now, in review or approved, a ticked finding too. Not
there: a part of an image, a value this file lists itself, which is clicked here, and a Redacted value, which has no
stand-in.

**Its order:** the values most like the one picked come first: those that read alike (`spellings.ts`), then by how many words
they share, in any order and whatever the case. So "Sunita Sharma" comes after "Rajesh Sharma", and is only listed. The rest of
its type follow from A to Z. The search looks through all types.

**A value that another file has merged shows what it is written as.** Say "R. Sharma" is one value with "Rajesh Sharma" in the father's
notice, and is picked in the son's notice with "Rohit Sharma". The card then asks for the main spelling: with "R. Sharma" it
shows "Rajesh Sharma" and `PERSON_1`, with "Rohit Sharma" the son's own stand-in. So the user sees the father before they merge, and can
keep the son apart.

## 2. Which stand-in a merge gets

**A stand-in that has gone out in an approved file is borrowed, not changed.** Its spelling becomes the main one and its type the
merge's. The card doesn't ask: it shows "Rajesh Sharma" and `PERSON_1`. The approved Form 16 needs no new version and no notice.

A value has gone out when an approved file's pseudonymised file was made with the stand-in that value is written with by itself. Those
files list their stand-ins (`pseudonymised.json`), and the app reads the lists as the project opens.

| Among the merged values | The card | The stand-in |
| --- | --- | --- |
| None has gone out | Asks for the main spelling and the type, as today | That of the main spelling: the one it has, or a new one |
| One stand-in has gone out | Asks nothing | That one |
| Several different ones have | Asks for the main spelling, among those alone, and says "Bank statement.pdf keeps COMPANY_2 until a new version." | That of the spelling chosen |
| One of them is merged in another file | Asks for the main spelling, and shows what each choice gives | That of the spelling chosen, as section 3 writes it |
| A value joins the merge later | The same, over all of them | The same |

*   Only two stand-ins already out leave one person with two stand-ins, and no way of naming avoids it: both files are out already. Both still
    restore, and a new version of the second file writes the shared one.
*   **The cost:** Restore writes the borrowed spelling. A reply to the notice says "Rajesh Sharma", where the notice has
    "SHARMA RAJESH KUMAR", since a stand-in always restores to the text it was given for.
*   It is one rule for every One value merge, inside one file too. "Main spelling" in the row's menu offers what the card would.
*   **Redacted is never changed by borrowing.** If a value picked in this file is Redacted, the card asks for the type, as today.
*   Changing the type of a merged row stays the user's choice: it then gets that type's stand-in.

## 3. Where a merge is kept

**In `oneValues` of the file it was made in,** as every One value merge is, with the main spelling the card settled. A spelling
of another file is a row in it with no place here. The stored record can hold such a row already, so no stored format changes, and Undo,
Split, Discard draft and versions work as they do.

Not as a link in the table of stand-ins: a link is outside Undo, and would stay when the merge is undone.

**A merge counts for every file of the project.** When a file is made, each value in it is written as follows:

1.  A value in a merge of this file is written as that merge's main spelling.
2.  A value in none, or that main spelling itself, is looked up in the other files' merges as they are then, in review too. Where it is
    a spelling of one, it is written as that one's main spelling, and so on through all merges until there is none.
3.  Where the other files' merges disagree, it follows none of them. Where they lead in a circle, every file ends at the
    same spelling of it.

*   Two merges that share a spelling are never put together. "R. Sharma" with "Rajesh Sharma" in one notice and with "Rohit Sharma" in
    another leaves Rajesh and Rohit two people, and "R. Sharma" in a third file gets a stand-in of its own.
*   A spelling is looked up by its text and its type, the one it had before the merge or the one it got in it. So
    "M/S RAJESH SHARMA", a Company in the bank statement, follows a merge that made it a Person. A Redacted value is never looked up, and a
    merge typed Redacted counts only in its own file.
*   A merge counts while one of its spellings has a place in its file's list. When none has, it goes.

## 4. What carries over

If Auto finds "SHARMA RAJESH KUMAR" and "Rajesh Sharma" in a third file, they stay two rows there and are both written
`PERSON_1`. That holds for one of them alone, and for merges made inside one file.

The gate still asks one question for the spellings of one value. Hide hides them, and no longer copies the merge: the stand-in is
shared without it, and a copy would go on after the user splits the first.

| What | Happens |
| --- | --- |
| An approved file whose pseudonymised file is made | Never changes |
| An approved file whose pseudonymised file is not made yet | It is made with the merges as they are then |
| A file in review | No row, tick or type changes. Its next preview writes the shared stand-in |
| A preview kept from before | Is not shown again: it is made anew |
| Undo or Split in the file that merged | New files write two stand-ins again, unless another file's merge holds the two as well. Files already made stay |
| Undo in another file | Does not touch the merge |
| A reply already sent | Restores as before: no record of the table changes or goes |
| The file the other spelling came from is removed | The merge stays, with its main spelling and stand-in |
| The file that holds the merge is removed | The merge goes with it. New files write two stand-ins |

## 5. The Stand-ins tab

*   `PERSON_1` lists both spellings. A merge made in a file has no "Split off" in the tab, as today, and nothing in its place: it is
    split in the row of the file where it was made.
*   An approved file counts with the stand-ins its kept file has. So `COMPANY_2` keeps its row, and its hover on the page, while
    the bank statement says it.
*   The tab's own One value merge stays as it is, with its "Split off". There the user names the stand-in to keep.

## 6. Code

| File | Change |
| --- | --- |
| `engine/model/oneValues.ts` | Section 3: what a value is written as, from the file's own merges and the others'. A merge goes when no spelling has a place |
| `engine/model/stretches.ts` and its callers: `effects/standIns.ts`, `apply.ts`, `textFile.ts`, `versions.ts` in `engine/core/session/` | Use that in place of `mainSpelling` |
| `engine/core/session/selectors.ts` | The tab's rows, whose cache goes by document and must know the other merges too; a kept preview's tag, compared by what the merges say |
| `engine/core/session/slices/standIns.ts` | The stand-ins that have gone out, read from every version as the project opens, and added to as a file is made |
| `engine/core/session/slices/marks.ts` | Hide at the gate makes no merge |
| `engine/core/session/effects/shape.ts`, `engine/api/facade.ts` | `mergeAsOne` takes values of other documents beside the places picked; the list of those values |
| `engine/model/spellings.ts` | How alike two values are, for the order |
| `app/useMerging.ts`, `MergeCard.tsx`, a new `OtherFiles.tsx`, `StandInsTab.tsx` | Sections 1, 2 and 5 |
| `app/useReview.ts` | A merged row lists every spelling, also one with no place here |

## 7. Tests and accepted risks

`tests/e2e/merge-across-files.spec.ts`, with every file made judged by the outside checker:

1.  The Form 16 approved and downloaded, the notice merged and copied: both say `PERSON_1`, and a reply restores.
2.  Two values out with two stand-ins: the card's choice and line, both files restored, and a new version.
3.  A third file with both spellings, and one with one of them, a Company.
4.  A father and a son who share "R. Sharma" in two notices: the card shows the father in the son's notice; with the son's name as the
    main spelling they get two stand-ins.
5.  Undo, Split, a row removed, a file removed on either side, a reload, and a preview kept from before the merge.
6.  A Redacted value stays `[REDACTED]`, whatever is merged here or elsewhere, and is not in the list.
7.  The list: its order, search, types, a third pick, and the keyboard.

The gate's test in `one-value-merge.spec.ts` changes: two rows after Hide, with one stand-in.

| Risk | Answer |
| --- | --- |
| A merge split after files went out: `PERSON_1` stood for both names there | Accepted. It restores to the text it was given for, as after Split off today |
| The file that holds the merge is removed after another file went out with it | Accepted: a later version of that one writes its own stand-in |
| An approved file is removed, so the app no longer knows its stand-ins went out | Accepted: merges made before keep them |
| A name merged in one file means another person in a second file | Accepted: the same text has one stand-in in the whole project today |

## 8. Decisions

**The owner's, on 1 January 2027:** merges carry over to other files; a merge across files starts from "Merge with…"; no
question "Same person as…?"; the list in the card, not picks that stay while files are switched; the pill's words; no line about
Fill and Concatenate merge; file and places only in the list; no file named in the merged row; no line when nothing is alike; an
approved file's stand-in is borrowed rather than changed; no file named in the Stand-ins tab, which would read as the only file the
spelling stands in.

**Proposed here, which the owner accepted with the design on 1 January 2027**

| Proposal | Instead of |
| --- | --- |
| The borrowed stand-in settles the main spelling and the type, and the card doesn't ask | Asking for a spelling that Restore would not write |
| With two stand-ins out, the card asks which to keep, and says in one line what the other file keeps | Taking one without a word: the user would send two stand-ins for one person and not know |
| **Other files** shows only in Pseudonymise | In Redact too, where it would do nothing |
| Merges of files still in review count too | Approved ones only: a file sent meanwhile would go out with a second stand-in |
| In a third file the two spellings stay two rows, also after Hide at the gate | One merged row, copied there, which would outlive a Split |
| The list holds every value, not names alone, those of the same type first | Persons and companies only |

## 9. Alternatives

| Alternative | Why not |
| --- | --- |
| A naming scheme that keeps the spelling: `PERSON_1A` and `PERSON_1B` | Restore would bring back each spelling, but an AI tool may still read two people, or write `PERSON_1` alone; and two files out as `PERSON_1` and `PERSON_7` are no better off |
| A line in the file, "PERSON_7 is PERSON_1" | Adds text of ours to a client's document |
| A link in the table for every merge | Undo and Split would have to change the table as well, for every file at once |
| Put merges together wherever they share a spelling | Joins a father and a son through "R. Sharma", with nobody told |
