export const NICKNAME_REGEX = /^[A-Za-z0-9_]{3,16}$/

export function isValidNickname(nickname: string): boolean {
  return NICKNAME_REGEX.test(nickname)
}
