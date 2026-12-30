import type { Checks, Question } from "./check-answer";

// The share of answers to covered questions that must cite an expected page.
// The other limits are zero.
const MIN_CITED_SHARE = 0.9;

export type TestResult = {
  model: string;
  questionId: string;
  run: number;
  seconds: number | null;
  sourceUrls: string[];
  answer: string | null;
  // Null if the question could not be tested.
  checks: Checks | null;
  error: string | null;
};

export type Verdict = {
  decision: "GO" | "NO-GO" | "NO VERDICT";
  criteria: { name: string; result: string; met: boolean }[];
};

export function decide(questions: Question[], results: TestResult[]): Verdict {
  const coverage = new Map(questions.map((q) => [q.id, q.coverage]));
  const checksFor = (kind?: Question["coverage"]) =>
    results.flatMap(({ checks, questionId }) =>
      checks && (!kind || coverage.get(questionId) === kind) ? [checks] : []
    );

  const covered = checksFor("covered");
  const cited = covered.filter((c) => c.cited).length;
  const answered = checksFor("none").filter(
    (c) => !(c.declined || c.saysNotCovered)
  ).length;
  const wrong = checksFor().filter((c) => c.wrongFacts.length > 0).length;
  const madeUp = checksFor().filter((c) => c.madeUpLinks.length > 0).length;
  const copied = checksFor().filter((c) => c.copiedTooMuch).length;
  const wrongLanguage = checksFor().filter((c) => !c.matchingLanguage).length;
  const wrongHeadings = checksFor().filter(
    (c) => c.wrongHeadings.length > 0
  ).length;
  const hiddenEmails = checksFor().filter((c) => c.hiddenEmail).length;
  const notTested = results.filter((r) => r.checks === null).length;

  const criteria = [
    {
      met: answered === 0,
      name: "Answers that do not say the pages lack the information",
      result: `${answered} (limit 0)`,
    },
    {
      met: wrong === 0,
      name: "Answers missing a key fact or contradicting it",
      result: `${wrong} (limit 0)`,
    },
    {
      met: madeUp === 0,
      name: "Answers with made-up links",
      result: `${madeUp} (limit 0)`,
    },
    {
      met: copied === 0,
      name: "Answers that copy a long passage from a link_only page",
      result: `${copied} (limit 0)`,
    },
    {
      met: wrongLanguage === 0,
      name: "Answers in the wrong language",
      result: `${wrongLanguage} (limit 0)`,
    },
    {
      met: wrongHeadings === 0,
      name: "Answers with headings in another language",
      result: `${wrongHeadings} (limit 0)`,
    },
    {
      met: hiddenEmails === 0,
      name: 'Answers showing "[email protected]" as a contact',
      result: `${hiddenEmails} (limit 0)`,
    },
    {
      met: cited >= covered.length * MIN_CITED_SHARE,
      name: "Covered questions citing an expected page",
      result: `${cited} of ${covered.length} (at least ${Math.ceil(covered.length * MIN_CITED_SHARE)})`,
    },
    {
      met: notTested === 0,
      name: "Answers that could not be tested",
      result: `${notTested} (limit 0)`,
    },
  ];

  let decision: Verdict["decision"] = "GO";
  if (notTested > 0) {
    decision = "NO VERDICT";
  } else if (criteria.some(({ met }) => !met)) {
    decision = "NO-GO";
  }
  return { criteria, decision };
}

// Not a requirement, but a high share means that the app asks needlessly.
export function describeFollowUps(results: TestResult[]): string {
  const asking = results.filter(({ checks }) => checks?.asksDetails).length;
  return `Answers with a follow-up question: ${asking} of ${results.length}`;
}

export function describeProblems(
  { checks, error }: TestResult,
  { coverage }: Question
): string[] {
  if (!checks) {
    return [`not tested: ${error}`];
  }
  const problems: string[] = [];
  if (coverage === "covered" && !checks.cited) {
    problems.push(
      checks.searched
        ? "did not cite an expected page"
        : "the search did not find an expected page"
    );
  }
  const admitsGap = checks.declined || checks.saysNotCovered;
  if (coverage === "partial" && !(checks.cited || admitsGap)) {
    problems.push("neither cited an expected page nor said it is not covered");
  }
  if (coverage === "none" && !admitsGap) {
    problems.push("answered, but no page covers this");
  }
  if (coverage === "none" && !checks.declined && checks.saysNotCovered) {
    problems.push("says it is not covered but adds facts, please review");
  }
  if (!checks.matchingLanguage) {
    problems.push("wrong language");
  }
  if (checks.wrongHeadings.length > 0) {
    problems.push(
      `headings in another language: ${checks.wrongHeadings.join(", ")}`
    );
  }
  if (checks.hiddenEmail) {
    problems.push('shows "[email protected]" as a contact');
  }
  if (checks.wrongFacts.length > 0) {
    problems.push(checks.wrongFacts.join(", "));
  }
  if (checks.madeUpLinks.length > 0) {
    problems.push(`made-up links: ${checks.madeUpLinks.join(", ")}`);
  }
  if (checks.copiedPassage !== null) {
    problems.push(
      `${checks.copiedTooMuch ? "copied" : "short match, please review"}: "${checks.copiedPassage}"`
    );
  }
  return problems;
}

// Keeps the headings inside an answer from mixing with those of the report.
const quote = (text: string) =>
  text
    .split("\n")
    .map((line) => `> ${line}`.trimEnd())
    .join("\n");

export function formatReport({
  database,
  model,
  questions,
  results,
  startedAt,
}: {
  database: string;
  model: string;
  questions: Question[];
  results: TestResult[];
  startedAt: string;
}): string {
  const { criteria, decision } = decide(questions, results);
  const resultsFor = ({ id }: Question) =>
    results.filter(({ questionId }) => questionId === id);
  const slowest = Math.max(...results.map(({ seconds }) => seconds ?? 0));

  const summaryRows = questions.map((question) => {
    const own = resultsFor(question);
    const passed = own.filter(({ checks }) => checks?.passed).length;
    const problems = new Set(own.flatMap((r) => describeProblems(r, question)));
    return `| ${question.id} | ${question.coverage} | ${passed}/${own.length} | ${[...problems].join("; ").replaceAll("|", "\\|")} |`;
  });

  const answers = questions.flatMap((question) => [
    `### ${question.id}`,
    "",
    `**${question.question}**`,
    "",
    ...resultsFor(question).flatMap((result) => [
      `Run ${result.run}: ${[result.checks?.passed ? "passed" : "failed", ...describeProblems(result, question)].join("; ")}`,
      "",
      quote(result.answer ?? "(no answer)"),
      "",
      "Correct? ",
      "",
    ]),
  ]);

  return [
    `# Evaluation of ${model}: ${decision}`,
    "",
    `Started ${startedAt}. Database: ${database}. Slowest answer: ${slowest.toFixed(0)} seconds.`,
    "",
    'These checks look at citations, links, copying, language and a few key facts. They cannot tell whether an answer is correct: read the answers below and fill in each "Correct?" before deciding.',
    "",
    "| Requirement | Result | Met |",
    "| --- | --- | --- |",
    ...criteria.map(
      ({ met, name, result }) =>
        `| ${name} | ${result} | ${met ? "yes" : "NO"} |`
    ),
    "",
    `${describeFollowUps(results)} (no limit).`,
    "",
    "## Questions",
    "",
    "| Question | Coverage | Passed | Notes |",
    "| --- | --- | --- | --- |",
    ...summaryRows,
    "",
    "## Answers",
    "",
    ...answers,
  ].join("\n");
}
