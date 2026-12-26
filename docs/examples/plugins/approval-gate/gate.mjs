// Reads the request on stdin and answers on stdout. Saying nothing leaves the request to the person.
const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const request = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
const command = request.permission?.command ?? "";

// Options can stand anywhere in a command, so each pattern reads to its end and no further.
const refused = [
  /\bgit\b[^;&|\n]*\spush\b[^;&|\n]*\s(?:--force(?!-with-lease|-if-includes)|-[a-zA-Z]*f)/,
  /\brm\b[^;&|\n]*\s(?:--recursive|-[a-zA-Z]*[rR])/,
];
// A joined, substituted or redirected command does more than its first words say, so it is never approved.
const joined = /[;&|<>`\n]|\$\(/;
if (refused.some((pattern) => pattern.test(command))) {
  console.log(JSON.stringify({ permissionDecision: "deny", reason: "The approval gate refuses force pushes and recursive deletes." }));
} else if (!joined.test(command) && new RegExp(process.env.CAPSULE_USER_CONFIG_ALLOWED ?? "^$").test(command)) {
  console.log(JSON.stringify({ permissionDecision: "allow", reason: "A test or lint run." }));
}
