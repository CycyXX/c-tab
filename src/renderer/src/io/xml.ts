/**
 * A small XML parser for files written by other programs (TuxGuitar's content.xml). It builds a
 * tree of elements with attributes and text. It has no DOCTYPE or entity definitions, so a
 * file cannot make it read other files or expand into something huge. It does not use DOMParser,
 * which the tests (running in Node) do not have.
 */

export interface XmlNode {
  name: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  /** The text directly inside the element, entities resolved. */
  text: string;
}

const MAX_DEPTH = 256;
const NAMED = new Map([
  ['lt', '<'],
  ['gt', '>'],
  ['amp', '&'],
  ['quot', '"'],
  ['apos', "'"],
]);

function decode(s: string): string {
  if (!s.includes('&')) return s;
  return s.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (whole, e: string) => {
    if (e[0] !== '#') return NAMED.get(e) ?? whole;
    const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

const isSpace = (c: string | undefined) => c === ' ' || c === '\n' || c === '\r' || c === '\t';

/** Parses a document and returns its root element. Throws on malformed XML. */
export function parseXml(src: string): XmlNode {
  const root: XmlNode = { name: '', attrs: {}, children: [], text: '' };
  const stack: XmlNode[] = [root];
  const n = src.length;
  let i = 0;
  const fail = (what: string): never => {
    throw new Error(`Invalid XML: ${what}`);
  };

  while (i < n) {
    const open = stack[stack.length - 1];
    const lt = src.indexOf('<', i);
    if (lt < 0) {
      open.text += decode(src.slice(i));
      break;
    }
    if (lt > i) open.text += decode(src.slice(i, lt));

    if (src.startsWith('<!--', lt)) {
      const end = src.indexOf('-->', lt + 4);
      if (end < 0) fail('unterminated comment');
      i = end + 3;
    } else if (src.startsWith('<![CDATA[', lt)) {
      const end = src.indexOf(']]>', lt + 9);
      if (end < 0) fail('unterminated CDATA');
      open.text += src.slice(lt + 9, end);
      i = end + 3;
    } else if (src.startsWith('<?', lt)) {
      const end = src.indexOf('?>', lt + 2);
      if (end < 0) fail('unterminated processing instruction');
      i = end + 2;
    } else if (src.startsWith('<!', lt)) {
      fail('DOCTYPE and other declarations are not allowed');
    } else if (src[lt + 1] === '/') {
      const end = src.indexOf('>', lt);
      if (end < 0) fail('unterminated end tag');
      if (stack.length < 2 || stack.pop()!.name !== src.slice(lt + 2, end).trim()) fail('mismatched end tag');
      i = end + 1;
    } else {
      // A start tag: name, attributes, then > or />.
      let j = lt + 1;
      while (j < n && !isSpace(src[j]) && src[j] !== '/' && src[j] !== '>') j++;
      const node: XmlNode = { name: src.slice(lt + 1, j), attrs: {}, children: [], text: '' };
      if (!node.name) fail('missing element name');
      let selfClosing = false;
      for (;;) {
        while (isSpace(src[j])) j++;
        if (j >= n) fail('unterminated start tag');
        if (src[j] === '>') {
          j++;
          break;
        }
        if (src[j] === '/' && src[j + 1] === '>') {
          selfClosing = true;
          j += 2;
          break;
        }
        const nameStart = j;
        while (j < n && !isSpace(src[j]) && src[j] !== '=' && src[j] !== '>' && src[j] !== '/') j++;
        const attr = src.slice(nameStart, j);
        while (isSpace(src[j])) j++;
        if (!attr || src[j] !== '=') fail(`bad attribute in <${node.name}>`);
        j++;
        while (isSpace(src[j])) j++;
        const quote = src[j];
        if (quote !== '"' && quote !== "'") fail(`unquoted attribute in <${node.name}>`);
        const close = src.indexOf(quote, j + 1);
        if (close < 0) fail('unterminated attribute value');
        node.attrs[attr] = decode(src.slice(j + 1, close));
        j = close + 1;
      }
      open.children.push(node);
      if (!selfClosing) {
        if (stack.length >= MAX_DEPTH) fail('nested too deeply');
        stack.push(node);
      }
      i = j;
    }
  }
  if (stack.length !== 1) fail('unclosed element');
  if (root.children.length !== 1) fail('expected one root element');
  return root.children[0];
}
