/*
 * The answer to a reader that asks for Markdown where the site has no page. The host runs it;
 * the app never does. A file cannot do this: the host sends one with a 200, or 404.html as HTML.
 */
const TEXT = `# Page not found

There is no page at this address. It may have moved.

- [Every page, as Markdown](https://www.cpcl.dev/llms.txt)
- [Documentation](https://www.cpcl.dev/docs.md)
`;

export default function missing(_request, response) {
  response.writeHead(404, { "Content-Type": "text/markdown; charset=utf-8", Vary: "Accept" }).end(TEXT);
}
