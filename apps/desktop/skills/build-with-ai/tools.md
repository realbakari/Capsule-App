# Tools for an agent

A tool is an interface whose user cannot ask you a question. It has the name, the description and the answer, and nothing else.

## Decide on the tools

- Begin with what people want done, not with the calls the service happens to have. "Find an order by its number or email" is a tool. "Run any request" is not.
- Up to about fifteen actions, give each its own tool. With many more, offer one to search for an action and one to run it, because every description costs room in every conversation.
- Keep reading and changing apart, and mark which is which, so a program can let one pass and ask about the other.

## Describe them for a stranger

- What it does, when to use it, what comes back, and when to use another one instead: "Searches titles only. For the text, use `search_text`."
- Name each input as people say it, with its unit, its limits and an example. A list of allowed values beats a free text.
- Never put orders to the model or a promise about safety in a description. A sentence is not a lock.

## Answer usefully

- Return what the next step needs, in a few plain fields. Leave out raw dumps.
- Cut long answers yourself and say so: "10 of 847. Ask for page 2, or narrow the dates."
- An error says what was wrong and what to try. "No order 1042 in this account. Numbers start with A."
- Something that takes long gives a number to ask about later.
- Make a repeated change harmless. An agent that got no answer will try again.

## Keep it safe

- Every input is from outside, also when the agent is yours. Check it, and work out the real path or address before you use it.
- Act with the rights of the person who asked. Accept only a key that was made for this server, and never pass one on.
- What sends, pays, deletes or publishes shows the real values and waits for the person. That happens in code.
- A server on the person's machine listens only there, asks for a secret and checks who is calling.

## Try it

1. List and call every tool with the protocol's own inspector, with good and bad input.
2. Give an agent ten real tasks that name no tool. Look at which it chose, and where it went round in circles. Mend the description first, the code second.
3. Start it on a clean machine that has none of your tools or keys.

Report the tools, what each may change, the tasks that worked and those that did not.
