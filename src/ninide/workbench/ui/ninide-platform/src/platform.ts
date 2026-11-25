 









export function isMacOS(): boolean {
  if (typeof navigator === "undefined") return false;
  return /macintosh|mac os x/i.test(navigator.userAgent);
}

 
export const IS_MACOS = isMacOS();
