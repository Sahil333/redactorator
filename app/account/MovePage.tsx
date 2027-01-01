import { plural } from "../marks";
import { ScreenFrame } from "../ScreenFrame";
import type { Answer, Question } from "./useVisitorProjects";

interface MovePageProps {
  readonly question: Question;
  /** The address the person signed in with. */
  readonly email: string;
  readonly onAnswer: (answer: Answer) => void;
  readonly onSignOut: () => void;
}

const failures: Record<Answer, string> = {
  move: "Your projects could not be moved.",
  delete: "Some files could not be deleted.",
};

const button = "rounded-md px-4 py-2 aria-disabled:cursor-progress aria-disabled:opacity-60";
const filled = `${button} text-white`;

/** The two answers, while neither is held up. */
function Answers({ question, onAnswer }: Pick<MovePageProps, "question" | "onAnswer">) {
  const given = question.state === "working" ? question.answer : undefined;
  const isBusy = given !== undefined;
  const press = (answer: Answer) => () => {
    if (!isBusy) onAnswer(answer);
  };
  return (
    <>
      <button type="button" autoFocus={given === "delete"} aria-disabled={isBusy} onClick={press("delete")} className={`${filled} bg-delete hover:bg-delete/85`}>
        {given === "delete" ? "Deleting…" : "Delete them"}
      </button>
      <button type="button" autoFocus={given !== "delete"} aria-disabled={isBusy} onClick={press("move")} className={`${filled} bg-primary hover:bg-primary/85`}>
        Move to my account
      </button>
    </>
  );
}

/**
 * Asks, before an account's app opens, whether the projects a visitor made in this browser move to the
 * account or are deleted (docs/designs/try-before-sign-in.md, section 5). An answer that is held up
 * says why, with "Try again" for that answer in place of the two.
 */
export function MovePage({ question, email, onAnswer, onSignOut }: MovePageProps) {
  const heldUp = question.state === "open" || question.state === "failed" ? question : undefined;
  return (
    <ScreenFrame>
      <main className="flex items-start justify-center overflow-auto px-4 py-16">
        <section aria-labelledby="move-heading" className="flex w-full max-w-lg flex-col gap-3 rounded-md border border-rule bg-paper-raised px-6 py-5 text-ink">
          <h2 id="move-heading" className="font-semibold text-lg">
            Move your projects to your account?
          </h2>
          <p className="wrap-anywhere">They were made in this browser before you signed in as {email}.</p>
          <ul className="flex flex-col divide-y divide-rule rounded-md border border-rule">
            {question.projects.map(({ folder, name, documents }) => (
              <li key={folder} className="flex items-baseline justify-between gap-4 px-3 py-2">
                <span className="wrap-anywhere">{name ?? "A project that can't be read"}</span>
                {name !== undefined && <span className="shrink-0 text-ink-muted">{plural(documents, "document")}</span>}
              </li>
            ))}
          </ul>
          <p>Deleting removes these documents, and the names they replaced, for good.</p>
          <p role="status" className="empty:hidden">
            {question.state === "changed" ? "The list has changed. Choose again." : ""}
          </p>
          {heldUp !== undefined && (
            <p role="alert" className="text-mark">
              {heldUp.state === "open" ? "LocalGuard AI is open in another tab. Close it there first." : failures[heldUp.answer]}
            </p>
          )}
          <div className="mt-1 flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              aria-disabled={question.state === "working"}
              onClick={() => {
                if (question.state !== "working") onSignOut();
              }}
              className={`${button} mr-auto border border-rule hover:bg-paper-sunk`}
            >
              Sign out
            </button>
            {heldUp === undefined ? (
              <Answers question={question} onAnswer={onAnswer} />
            ) : (
              <button type="button" autoFocus onClick={() => onAnswer(heldUp.answer)} className={`${filled} bg-primary hover:bg-primary/85`}>
                Try again
              </button>
            )}
          </div>
        </section>
      </main>
    </ScreenFrame>
  );
}
