/** Error codes returned by the anonymous QR order route. */
export type ErrorCode =
  | "forbidden"
  | "invalidInput"
  | "invalidTable"
  | "tableNotOccupied"
  | "invalidItem"
  | "rateLimited"
  | "conflict"
  | "upstream"
  | "generic";
