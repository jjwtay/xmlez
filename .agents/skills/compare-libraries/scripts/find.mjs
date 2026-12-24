/** Finds packages for typed XML on npm, and marks those that `libraries.json` does not have. */
import { readFileSync } from "node:fs";

const QUERIES = [
  "xsd typescript",
  "xsd codegen",
  "xsd generator",
  "xsd parser",
  "xsd zod",
  "xml schema typescript",
  "xml to typescript class",
  "xml typescript decorators",
  "xml serializer typescript",
  "xml object mapping",
  "xml data binding",
  "typed xml",
  "xml zod",
  "keywords:xsd",
  "keywords:xml-schema",
];
const XML = /xml|xsd/i;
const TYPED =
  /xsd|xml.?schema|decorator|typed|type.?safe|typescript|mapping|binding|codegen|class|zod/i;
/** Packages for one format or product, for another job, and `xsd` in the sense of RDF. */
const OTHER = [
  /^@comunica\/|^@types\/|^@_linked\/|invoice|fattura|cfdi|sepa|camt|docx|wsdl|soap|junit|xunit/i,
  /sitemap|zugferd|peppol|ksef|s1000d|rqml|pdf|signature|abap/i,
  /validator|validation of|validate.?with|lint|wasm|json|duration|pattern|character|\bsax\b/i,
];
const MIN_WEEKLY = 100;

const { compared, leftOut } = JSON.parse(
  readFileSync(new URL("../libraries.json", import.meta.url), "utf8"),
);

const found = new Map();
await Promise.all(
  QUERIES.map(async (query) => {
    const url = `https://registry.npmjs.org/-/v1/search?size=100&text=${encodeURIComponent(query)}`;
    const response = await fetch(url);
    if (!response.ok) {
      console.log(`SEARCH FAILED for "${query}": ${response.status}`);
      return;
    }
    for (const entry of (await response.json()).objects) {
      found.set(entry.package.name, entry);
    }
  }),
);

function statusOf(name) {
  if (name.startsWith("@xmlez/")) {
    return "ours";
  }
  if (name in compared) {
    return "compared";
  }
  return name in leftOut ? "left out" : "unlisted";
}

const weeklyOf = ({ downloads }) => downloads?.weekly ?? 0;
const relevant = [...found.values()]
  .filter((entry) => {
    const { name, description = "" } = entry.package;
    const text = `${name} ${description}`;
    const isListed = statusOf(name) !== "unlisted";
    const isTyped =
      XML.test(text) && TYPED.test(text) && !OTHER.some((pattern) => pattern.test(text));
    return isListed || (isTyped && weeklyOf(entry) >= MIN_WEEKLY);
  })
  .toSorted((a, b) => weeklyOf(b) - weeklyOf(a));
for (const entry of relevant) {
  const { name, version, date = "", description = "" } = entry.package;
  console.log(
    `${statusOf(name).padEnd(9)} ${String(weeklyOf(entry)).padStart(9)}/week  ${name} ${version} ${date.slice(0, 10)}  ${description.slice(0, 90)}`,
  );
}
