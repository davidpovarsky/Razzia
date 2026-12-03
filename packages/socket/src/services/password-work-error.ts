export class PasswordWorkBusyError extends Error {
  constructor() {
    super("Password work capacity is temporarily full")
    this.name = "PasswordWorkBusyError"
  }
}
