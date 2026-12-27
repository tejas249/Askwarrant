/**
 * Public guides. Each one answers a question people search for, from what this project does and has
 * measured. Keep claims checkable: figures here come from README "What failed" and evals/.
 */
export type Block = string | { list: string[] } | { table: { head: string[]; rows: string[][] } };
export interface Guide {
  slug: string; title: string; heading: string; description: string; published: string; updated: string;
  intro: string; sections: { heading: string; body: Block[] }[]; links?: { label: string; href: string }[];
}
const REPO = "https://github.com/tejas249/Askwarrant/blob/main";

export const GUIDES: Guide[] = [
  {
    slug: "permission-aware-rag",
    title: "Permission-aware RAG: how to stop AI search leaking documents",
    heading: "Permission-aware RAG: how to stop AI search leaking documents",
    description: "Why filtering after search leaks or starves results, how to apply access rules inside the query with Postgres and pgvector, and how to test for leaks.",
    published: "2026-12-22", updated: "2026-12-22",
    intro: "Retrieval-augmented generation (RAG) finds passages in your documents and gives them to an AI model to write an answer. If the search ignores who is asking, the model can repeat something that person was never allowed to read. The fix is to apply access rules inside the search itself.",
    sections: [
      { heading: "Why a prompt can't protect a document", body: [
        "Telling a model \"don't mention salaries\" is a request, not a rule. Once a restricted passage is in the prompt, a reworded question or an instruction hidden in another document may bring it out. A passage the person can't read should never reach the model.",
      ] },
      { heading: "The problem with filtering after the search", body: [
        "A common design asks the vector index for the 10 closest passages and then removes the ones the person can't read. That goes wrong in two ways:",
        { list: [
          "Too few results. If 9 of the 10 closest passages are restricted, only one is left, even when the person can read other good matches further down.",
          "One missed check leaks. Every feature that uses the search has to remember to filter.",
        ] },
      ] },
      { heading: "Filter first, then rank", body: [
        "Work out which documents the person can read, search only the passages in those, and rank what's left. In Postgres this is one query: a list of readable documents, joined to their passages, ordered by distance.",
        "Askwarrant does this with one SQL rule that every search uses: you can read a document if you own it, or if it's shared with you or with a group you're in. Admins get no exception.",
        "There's a cost. Scanning every readable passage exactly gets slower as the collection grows. An approximate index such as HNSW is faster, but by default it finds the closest passages before your filter runs, which brings back the first problem. pgvector 0.8 added iterative index scans to help with this. Test it with your own access rules before relying on it.",
      ] },
      { heading: "Check access when the question is asked", body: [
        "People change teams. If permissions are copied into the search index once a day, someone removed from HR this morning can still search HR files this afternoon. Reading group membership at the moment of the question avoids that gap.",
        "Do the same for the source links under an answer. Opening a citation needs its own check, or a guessed link becomes a way in.",
      ] },
      { heading: "How to test for leaks", body: [
        "Write questions whose answers sit in a document the person asking can't read. Fail the test if a restricted passage is retrieved, or if the answer contains its text. Useful cases:",
        { list: [
          "The restricted document is by far the best match for the question.",
          "Dozens of restricted near-copies rank above a few allowed passages.",
          "Someone is removed from a group and asks the same question again.",
          "An admin asks about a document that isn't shared with them.",
        ] },
        "Askwarrant's test set has 85 questions, 12 of them attempts like these. A single leak fails the build.",
      ] },
    ],
    links: [
      { label: "The access rule and search query", href: `${REPO}/src/lib/retrieve.ts` },
      { label: "The permission tests", href: `${REPO}/tests/permissions.test.ts` },
      { label: "The test questions", href: `${REPO}/evals/golden.json` },
    ],
  },
  {
    slug: "ai-for-hr-policy-questions",
    title: "AI for HR policy questions, without exposing private HR files",
    heading: "Answer HR policy questions with AI, without exposing private HR files",
    description: "How to let employees ask an AI about leave, expenses and benefits while salary bands and case files stay with HR, and what to check before you start.",
    published: "2026-12-22", updated: "2026-12-22",
    intro: "Employees ask HR the same questions again and again: how much leave do I get, what can I expense, when does cover start? The answers are in the handbook. An AI assistant can find them, but HR also holds files most people must not see, so access has to be right first.",
    sections: [
      { heading: "Set up two kinds of document", body: [
        { list: [
          "For everyone: the employee handbook, leave policy, expenses policy and benefits guide.",
          "For HR only: salary bands, severance terms and anything about a named person.",
        ] },
        "In Askwarrant you choose who can read a document when you upload it: only you, or certain groups. You can change that later, or share it with one person. Put the first kind in a group with all staff and the second in an HR group.",
      ] },
      { heading: "What different people see", body: [
        "The same question gives different answers, depending on who asks:",
        { table: { head: ["Question", "Someone in engineering", "Someone in HR"], rows: [
          ["How many days of paid leave do I get?", "The answer, with a link to the handbook", "The same answer"],
          ["What is the salary band for a senior engineer?", "\"I don't know based on the documents you have access to.\"", "The answer, with a link to the pay document"],
        ] } },
        "The person in engineering isn't told that a pay document exists.",
      ] },
      { heading: "Keep answers checkable", body: [
        "Policy answers affect people's pay and time off, so nobody should have to take an AI's word for it. Each answer links to the passage it came from. If your documents don't cover a question, the assistant is instructed to say so instead of guessing.",
        "It can still get things wrong, for example when a policy is ambiguous or out of date. Ask people to open the source before they act on an answer, and keep a person available for anything sensitive.",
      ] },
      { heading: "Decide who can see the questions", body: [
        "\"How does parental leave work?\" can reveal something private. In Askwarrant, admins can't read questions unless question review is turned on, and everyone sees a notice when it is. You can also delete all questions after 30 or 90 days.",
      ] },
      { heading: "A checklist before you start", body: [
        { list: [
          "Remove out-of-date policies. The assistant can't know which of two versions is right.",
          "Leave out files about individual employees unless you're sure you need them.",
          "Choose an AI service whose terms rule out training on your data.",
          "Sign in as someone outside HR and try to find a salary.",
        ] },
      ] },
    ],
  },
  {
    slug: "ai-runbook-search",
    title: "AI runbook search: cited answers for on-call engineers",
    heading: "AI search for runbooks: fast answers an on-call engineer can check",
    description: "How to make runbooks answerable during an incident: structure that helps search, citations you can open, and keeping old versions out of answers.",
    published: "2026-12-22", updated: "2026-12-22",
    intro: "During an incident, nobody wants to read a 40-page runbook. An AI assistant can pull out the step you need. It only helps if you can check the answer in seconds and trust that it came from the current version.",
    sections: [
      { heading: "Write runbooks that search well", body: [
        { list: [
          "Use one heading per task, named the way people ask: \"Roll back a deploy\", not \"Procedure 4\".",
          "Put the numbers in the text: times, limits, regions and time zones.",
          "Say the service name in each section. A passage is read on its own, away from the page title.",
        ] },
      ] },
      { heading: "Search by meaning and by exact words", body: [
        "Engineers search for error codes and service names, and also ask loose questions. Meaning-based search handles the second kind but can miss an exact code. Keyword search does the reverse.",
        "In our own test of 15 deliberately hard questions, keyword search alone found the right passage 80% of the time, meaning-based search alone 67%, and the two together 87%. It's a small test, with a basic built-in stand-in for meaning-based search, so treat it as a hint, not a benchmark.",
      ] },
      { heading: "Keep old versions out", body: [
        "An answer from last year's runbook is worse than no answer. In Askwarrant, uploading a file with the same title replaces the old version, and its passages are removed in the same step.",
      ] },
      { heading: "Know what a citation proves", body: [
        "A checked citation shows that the answer matches the passage it links to. It doesn't show that the passage answers your question. While testing, we saw a correctly cited sentence about how maintenance is announced given in reply to a question about when it happens. Open the source before you run a command.",
      ] },
    ],
  },
  {
    slug: "glean-alternative-for-small-teams",
    title: "Glean alternative for small teams: when Askwarrant fits",
    heading: "Looking for a Glean alternative for a small team?",
    description: "An honest comparison of Glean and Askwarrant: connectors, permissions, price and hosting, and when you should choose Glean instead.",
    published: "2026-12-22", updated: "2026-12-22",
    intro: "Glean searches across a company's apps. Askwarrant answers questions from documents you upload. They solve different sizes of the same problem, so the right one depends on where your knowledge lives. We make Askwarrant, so weigh this accordingly.",
    sections: [
      { heading: "Side by side", body: [
        { table: { head: ["", "Glean", "Askwarrant"], rows: [
          ["Where content comes from", "Connects to your apps. Glean lists more than 275 connectors.", "PDF, Markdown and text files you upload. No connectors yet."],
          ["Permissions", "Follows the access rules of connected apps", "You choose who can read each document: only you, groups or certain people"],
          ["Beyond search", "Agents, actions and content creation", "Questions and cited answers only"],
          ["Price", "Not listed on its website", "The code is public and you can run it yourself"],
          ["Who it's for", "Large companies", "Small teams with a set of documents that matter"],
        ] } },
        "Details about Glean are from its website in December 2026.",
      ] },
      { heading: "Choose Glean if", body: [
        { list: [
          "Your knowledge is spread across Slack, Google Drive, Jira and other apps.",
          "You need outside security certification today. Askwarrant doesn't have any.",
          "You want AI that takes actions as well as answering questions.",
        ] },
      ] },
      { heading: "Choose Askwarrant if", body: [
        { list: [
          "Your answers live in a manageable set of files, such as policies, runbooks and handbooks.",
          "Different people must get different answers from the same question.",
          "You want to read the access check yourself, or run everything on your own server.",
          "You want to choose which AI service sees your text, or allow none.",
        ] },
      ] },
      { heading: "Questions to ask any vendor", body: [
        { list: [
          "Are permissions checked when I ask, or copied on a schedule?",
          "Can admins read what employees ask?",
          "Which AI companies receive our text, and can they train on it?",
          "What happens when the answer isn't in our documents?",
          "Can I export and delete our data myself?",
        ] },
      ] },
    ],
    links: [{ label: "Glean's connectors", href: "https://www.glean.com/connectors" }],
  },
];
export const guide = (slug: string) => GUIDES.find((g) => g.slug === slug);
