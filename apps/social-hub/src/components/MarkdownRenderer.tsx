import React from 'react';
import { validateExternalGatewayUrl } from '@research/shared-types';

interface MarkdownRendererProps {
  readonly content: string;
}

function renderInline(text: string): React.ReactNode[] {
  const tokens: React.ReactNode[] = [];
  const pattern = /(!\[[^\]]*\]\(https:\/\/[^)]+\)|\[[^\]]+\]\(https:\/\/[^)]+\)|\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('![')) {
      const m = /^!\[([^\]]*)\]\((https:\/\/[^)]+)\)$/.exec(token);
      if (m && m[2] && validateExternalGatewayUrl(m[2]).ok) {
        tokens.push(
          <img
            key={key++}
            src={m[2]}
            alt={m[1] ?? ''}
            className="md-image"
            loading="lazy"
          />
        );
      } else {
        tokens.push(token);
      }
    } else if (token.startsWith('[')) {
      const m = /^\[([^\]]+)\]\((https:\/\/[^)]+)\)$/.exec(token);
      if (m && m[2] && validateExternalGatewayUrl(m[2]).ok) {
        tokens.push(
          <a key={key++} href={m[2]} rel="noreferrer" className="md-link">
            {m[1]}
          </a>
        );
      } else {
        tokens.push(token);
      }
    } else if (token.startsWith('**') && token.endsWith('**')) {
      tokens.push(<strong key={key++}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith('`') && token.endsWith('`')) {
      tokens.push(<code key={key++}>{token.slice(1, -1)}</code>);
    } else if (token.startsWith('*') && token.endsWith('*')) {
      tokens.push(<em key={key++}>{token.slice(1, -1)}</em>);
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    tokens.push(text.slice(lastIndex));
  }
  return tokens;
}

export const MarkdownRenderer: React.FC<MarkdownRendererProps> = ({ content }) => {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? '';
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    if (trimmed.startsWith('```')) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !(lines[i] ?? '').trim().startsWith('```')) {
        codeLines.push(lines[i] ?? '');
        i += 1;
      }
      i += 1;
      blocks.push(
        <pre key={blocks.length} className="md-code-block">
          <code>{codeLines.join('\n')}</code>
        </pre>
      );
      continue;
    }

    if (trimmed.startsWith('### ')) {
      blocks.push(<h4 key={blocks.length}>{renderInline(trimmed.slice(4))}</h4>);
      i += 1;
      continue;
    }
    if (trimmed.startsWith('## ')) {
      blocks.push(<h3 key={blocks.length}>{renderInline(trimmed.slice(3))}</h3>);
      i += 1;
      continue;
    }
    if (trimmed.startsWith('# ')) {
      blocks.push(<h2 key={blocks.length}>{renderInline(trimmed.slice(2))}</h2>);
      i += 1;
      continue;
    }
    if (trimmed === '---' || trimmed === '***') {
      blocks.push(<hr key={blocks.length} className="md-divider" />);
      i += 1;
      continue;
    }
    if (trimmed.startsWith('> ')) {
      const quotes: string[] = [];
      while (i < lines.length && (lines[i] ?? '').trim().startsWith('> ')) {
        quotes.push((lines[i] ?? '').trim().slice(2));
        i += 1;
      }
      blocks.push(
        <blockquote key={blocks.length} className="md-quote">
          {renderInline(quotes.join(' '))}
        </blockquote>
      );
      continue;
    }
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test((lines[i] ?? '').trim())) {
        items.push((lines[i] ?? '').trim().replace(/^\d+\.\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ol key={blocks.length} className="md-list">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ol>
      );
      continue;
    }
    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test((lines[i] ?? '').trim())) {
        items.push((lines[i] ?? '').trim().replace(/^[-*]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul key={blocks.length} className="md-list">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ul>
      );
      continue;
    }

    const paraLines: string[] = [];
    while (
      i < lines.length &&
      (lines[i] ?? '').trim() &&
      !(lines[i] ?? '').trim().startsWith('#') &&
      !(lines[i] ?? '').trim().startsWith('>') &&
      !(lines[i] ?? '').trim().startsWith('```') &&
      !/^(\d+\.|[-*])\s+/.test((lines[i] ?? '').trim())
    ) {
      paraLines.push((lines[i] ?? '').trim());
      i += 1;
    }
    blocks.push(
      <p key={blocks.length} className="md-paragraph">
        {renderInline(paraLines.join(' '))}
      </p>
    );
  }

  return <div className="md-prose">{blocks}</div>;
};
