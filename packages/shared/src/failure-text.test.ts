import { expect, it } from "vitest";
import { conversationTooLong, detectUsageLimit, failureText } from "./index.js";

it("says a provider's error in its own words, without the data around them", () => {
  expect(failureText('API Error: 529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"},"request_id":"r"}')).toBe("API Error 529: Overloaded");
  expect(failureText('{"error":{"message":"The model x does not exist.","type":"invalid_request_error","code":"model_not_found"}}')).toBe("The model x does not exist.");
  expect(failureText('{"detail":"Unsupported parameter: x"}')).toBe("Unsupported parameter: x");
  expect(failureText('{"error":"{\\"message\\":\\"Inner words\\"}"}')).toBe("Inner words");
});

it("keeps what decides the next step", () => {
  expect(failureText('401 {"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}')).toBe("401: invalid x-api-key (authentication error)");
  expect(detectUsageLimit(failureText('429 {"error":{"type":"rate_limit_error","message":"Slow down"}}')).limited).toBe(true);
  expect(conversationTooLong(failureText('{"error":{"code":"context_length_exceeded","message":"Too many tokens"}}'))).toBe(true);
});

it("leaves alone what is not such an error", () => {
  for (const text of ["", "Overloaded", "Could not read {name}", '{"id":1}', 'Expected "}" but found {a}']) expect(failureText(text)).toBe(text);
});
