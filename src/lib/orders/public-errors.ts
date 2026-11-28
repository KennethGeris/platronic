/** Error codes returned by the anonymous QR order route. */
export type ErrorCode =
  | "forbidden"
  | "invalidInput"
  | "invalidTable"
  | "invalidItem"
  | "rateLimited"
  | "conflict"
  | "upstream"
  | "generic";
