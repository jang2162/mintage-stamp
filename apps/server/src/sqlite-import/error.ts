/** 사람이 고칠 수 있는 오류. 무엇이 안 됐고 무엇을 할지 담는다. */
export class SqliteImportError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SqliteImportError'
  }
}
