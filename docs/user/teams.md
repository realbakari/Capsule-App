# Agent teams

A team is two to four agents working on one goal in one folder. They can come
from different makers. They talk on a shared board that you can read and write
on.

## Start a team

1. In a new conversation, choose **Run on…** under the message box, then
   **Team**.
2. Pick the agents. The first one leads. Say what each looks after if you want
   to, such as `Tests`.
3. Write the goal and send it.

A good goal names the parts and what the agents must agree on first:

```prompt
Add refunds. The lead owns the API and the database. @codex owns the refund page. @cursor writes the tests from the API’s description. Agree on the API here before anyone builds on it.
```

The team works in your current checkout, or in one shared worktree if you chose
**Worktree** for the conversation. An agent that shows **Can't use the team
board** cannot join. **Run on…** is not offered in a temporary conversation,
because a team's conversations are saved.

Only the lead starts at once. It splits the work and hands parts to the others.
A teammate uses its account only when someone gives it something to do. Teammates
start with the lead's permission and in the same mode, Plan or Act.

## A team from start to finish

| Who | What happens |
| --- | --- |
| You | “Add refunds”, as above |
| Lead | Reads the code and writes on the board: “A refund has an amount in cents, a reason and an order. @codex the page can start.” |
| Codex | Builds the page, then asks: “@claude may a refund be larger than what is left?” |
| Lead | Answers no, and adds that rule to the API |
| Cursor | Writes the tests, finds that two refunds together can pass the limit, and names the lead |
| Lead | Fixes it, runs all the tests and writes to you |

You read one board, and step in where a decision is yours.

## Follow the work

**Team** opens beside the conversation. It shows what each agent is doing and
every message on the board. Choose an agent to open its conversation, where you
can stop it, answer its approvals and review its changes as usual.

Write in the box under the board to join in. Name an agent with `@`, such as
`@codex`, to start a turn for it, or `@all` for everyone. A message that names
nobody goes to the lead. When an agent asks you something, the panel says so.

After 20 turns that the agents started for each other, the team waits for you.
Choose **Continue** or write a message to let it go on. It also waits if Capsule
quit while one of them was working, and the panel says who was interrupted.

If a teammate's turn failed or you stopped it, other agents cannot start it
again. The board says so. Name it in a message to let it go on.

**Stop everyone** ends every turn the team is running, and what was waiting does not start. **Continue** starts what the board had asked for again.

### The check runs when everyone is done

If your project [checks every turn](verification.md#let-the-agent-fix-a-failed-check),
Capsule waits until no agent is working in the folder. It then runs the check once, for
everything the team left there.

## When not to use a team

- **The parts touch the same files.** Agents in one folder can overwrite each other.
  Use one agent, or [cards with a worktree each](board.md).
- **Each step needs the one before it.** Nobody can start early, so one agent is
  faster.
- **It takes less than a few minutes.** Explaining the split takes longer.

## End a team

Choose **End team**. The agents stop starting turns for each other. Their
conversations and files stay.

To keep agents together after a goal is done, or across projects, use a
[channel](channels.md).

To have agents try the same task apart and keep the best result, see [Compare agents on one task](best-of-n.md).
