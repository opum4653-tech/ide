const MAX_REPEAT = 200;

 




export function preprocessMarkdown(source: string): string {
  let result = source;

  result = result.replace(/(.)\1{200,}/g, (match, char: string) => {
    return `${char.repeat(MAX_REPEAT)}…[${match.length - MAX_REPEAT} chars omitted]`;
  });

  result = result.replace(/\\\[([\s\S]*?)\\\]/g, (_, content: string) => `$$${content}$$`);
  result = result.replace(/\\\(([\s\S]*?)\\\)/g, (_, content: string) => `$${content}$`);

  return result;
}
