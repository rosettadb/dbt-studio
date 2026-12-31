/**
 * A step of a transfer that could not be done, with a message written for
 * the user. Anything else that is thrown is a defect and is logged as one.
 */
export class TransferFailure extends Error {}
