const fs = require("node:fs");
const { createRequire } = require("node:module");
const path = require("node:path");

const SCENARIO_ID = /^[A-Z]+-R\d+\.[1-9]\d*$/;
// Matches the source text of a title, so it also finds titles that are not literals.
const MARKED_TITLE = /^["'`]\[[A-Z]+-R/;
// A test with one of these modifiers does not fail when the behavior it names breaks.
const UNVERIFIED_MODIFIERS = ["skip", "todo", "fails"];
const CONDITIONAL_FACTORIES = ["skipIf", "runIf"];
// These take their own arguments and return the function that registers the test, as in
// `test.each([1, 2])("title", callback)`.
const FACTORIES = ["each", "for", ...CONDITIONAL_FACTORIES];
const TEST_FILE = /\.(?:test|spec)\.[jt]sx?$/;
const SOURCE_FILE = /\.[jt]sx?$/;

function getRegistration(expression, ts) {
  const modifiers = [];
  while (!ts.isIdentifier(expression)) {
    const isFactoryCall =
      ts.isCallExpression(expression) ||
      ts.isTaggedTemplateExpression(expression);
    const property = isFactoryCall
      ? expression.expression || expression.tag
      : expression;
    if (
      !ts.isPropertyAccessExpression(property) ||
      FACTORIES.includes(property.name.text) !== isFactoryCall
    ) {
      return null;
    }
    modifiers.push(property.name.text);
    expression = property.expression;
  }
  return ["test", "it", "describe"].includes(expression.text)
    ? { name: expression.text, modifiers }
    : null;
}

function parseTestReferences(source, ts) {
  const tree = ts.createSourceFile(
    source.path,
    source.text,
    ts.ScriptTarget.Latest,
    true,
  );
  const references = [];
  const problems = [];
  function problem(node, message) {
    problems.push({
      path: source.path,
      line: tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1,
      message,
    });
  }
  for (const diagnostic of tree.parseDiagnostics) {
    problems.push({
      path: source.path,
      line: tree.getLineAndCharacterOfPosition(diagnostic.start).line + 1,
      message: ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"),
    });
  }
  const visitedRegistrations = new Set();
  function isMarkedTest(node, name) {
    return (
      name !== "describe" &&
      MARKED_TITLE.test(node.arguments[0]?.getText(tree) ?? "")
    );
  }
  function reportMisplacedTest(node) {
    problem(
      node,
      "Register scenario tests unconditionally, at module scope or in the inline callback of a describe call that takes no options; use test.each for several inputs",
    );
  }
  // Covers the whole file, including the places that visit() does not read.
  function checkEveryRegistration(node) {
    const registration =
      ts.isCallExpression(node) && getRegistration(node.expression, ts);
    if (registration) {
      const { name, modifiers } = registration;
      if (modifiers.includes("only")) {
        problem(
          node,
          "Focused Vitest tests or suites (.only) can omit scenario coverage",
        );
      }
      if (
        !visitedRegistrations.has(node) &&
        !modifiers.some((modifier) =>
          UNVERIFIED_MODIFIERS.includes(modifier),
        ) &&
        isMarkedTest(node, name)
      ) {
        reportMisplacedTest(node);
      }
    }
    ts.forEachChild(node, checkEveryRegistration);
  }
  function containsReturn(node) {
    if (ts.isFunctionLike(node)) return false;
    return (
      ts.isReturnStatement(node) ||
      Boolean(ts.forEachChild(node, containsReturn))
    );
  }
  function visit(node, skipped = false, conditional = false) {
    if (ts.isSourceFile(node) || ts.isBlock(node)) {
      const canReturn = containsReturn(node);
      for (const statement of node.statements) {
        visit(statement, skipped, conditional || canReturn);
      }
      return;
    }
    if (ts.isExpressionStatement(node)) {
      visit(node.expression, skipped, conditional);
      return;
    }
    if (ts.isCallExpression(node)) {
      const registration = getRegistration(node.expression, ts);
      if (registration) {
        visitedRegistrations.add(node);
        const { name, modifiers } = registration;
        skipped ||= modifiers.some((modifier) =>
          UNVERIFIED_MODIFIERS.includes(modifier),
        );
        conditional ||= modifiers.some((modifier) =>
          CONDITIONAL_FACTORIES.includes(modifier),
        );
        // Vitest also takes an options object before the callback. The check rejects it,
        // since options such as { skip: true } can keep the test from verifying anything.
        const [title, callback] = node.arguments;
        const hasInlineCallback =
          callback &&
          (ts.isArrowFunction(callback) || ts.isFunctionExpression(callback));
        const literal =
          title &&
          (ts.isStringLiteral(title) ||
            ts.isNoSubstitutionTemplateLiteral(title));
        if (!skipped && isMarkedTest(node, name)) {
          if (conditional) {
            reportMisplacedTest(node);
          } else if (!literal) {
            problem(
              title,
              "Use a literal Vitest title such as '[DEMO-R1.1] verifies the result'",
            );
          } else {
            const marker = /^\[([^\]]+)\]\s+\S/.exec(title.text);
            const ids = marker
              ? marker[1].split(",").map((id) => id.trim())
              : [];
            if (!ids.length || ids.some((id) => !SCENARIO_ID.test(id))) {
              problem(
                title,
                "Start the Vitest title with '[DEMO-R1.1]' or '[DEMO-R1.1, DEMO-R1.2]', followed by its name",
              );
            } else if (!hasInlineCallback) {
              problem(
                node,
                "A scenario test needs an inline callback as its second argument, not an options object",
              );
            } else {
              for (const id of ids) {
                references.push({
                  path: source.path,
                  line:
                    tree.getLineAndCharacterOfPosition(title.getStart(tree))
                      .line + 1,
                  id,
                });
              }
            }
          }
        }
        if (name === "describe" && hasInlineCallback) {
          visit(callback.body, skipped, conditional);
        }
        return;
      }
    }
  }
  visit(tree);
  checkEveryRegistration(tree);
  return { references, problems };
}

function collectTestReferences(frontendRoot) {
  const ts = createRequire(path.join(frontendRoot, "package.json"))(
    "typescript",
  );
  const report = { references: [], problems: [] };
  function visitDirectory(directory, inTests = false) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (entry.name === "node_modules") continue;
      const filename = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        visitDirectory(filename, inTests || entry.name === "__tests__");
      } else if (
        entry.isFile() &&
        (TEST_FILE.test(entry.name) ||
          (inTests && SOURCE_FILE.test(entry.name)))
      ) {
        const result = parseTestReferences(
          {
            path: `frontend/${path.relative(frontendRoot, filename).split(path.sep).join("/")}`,
            text: fs.readFileSync(filename, "utf8"),
          },
          ts,
        );
        report.references.push(...result.references);
        report.problems.push(...result.problems);
      }
    }
  }
  visitDirectory(path.join(frontendRoot, "src"));
  return report;
}

module.exports = { parseTestReferences, collectTestReferences };

if (require.main === module) {
  const frontendRoot = path.resolve(process.argv[2] || "frontend");
  process.stdout.write(
    JSON.stringify(collectTestReferences(frontendRoot)) + "\n",
  );
}
