import React from 'react';
import ReactMarkdown from 'react-markdown';

const isSeparatorCell = (cell) => /^:?-{3,}:?$/.test(cell.trim());

const splitPipeRow = (line) => {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  const cells = [];
  let current = '';
  let escaped = false;

  for (const char of trimmed) {
    if (escaped) {
      current += char;
      escaped = false;
    } else if (char === '\\') {
      escaped = true;
    } else if (char === '|') {
      cells.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }

  cells.push(current.trim());
  return cells;
};

const isTableStart = (lines, index, inFence) => {
  if (inFence || !lines[index + 1] || !lines[index]?.includes('|')) return false;
  const separatorCells = splitPipeRow(lines[index + 1]);
  return separatorCells.length > 1 && separatorCells.every(isSeparatorCell);
};

export const parseMarkdownBlocks = (content) => {
  const lines = String(content || '').split('\n');
  const blocks = [];
  let textBuffer = [];
  let inFence = false;

  const flushText = () => {
    if (textBuffer.length) {
      blocks.push({ type: 'markdown', content: textBuffer.join('\n') });
      textBuffer = [];
    }
  };

  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].trim().startsWith('```')) inFence = !inFence;

    if (isTableStart(lines, i, inFence)) {
      flushText();
      const tableLines = [lines[i]];
      i += 2;
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        tableLines.push(lines[i]);
        i += 1;
      }
      i -= 1;
      blocks.push({ type: 'table', rows: tableLines.map(splitPipeRow) });
      continue;
    }

    textBuffer.push(lines[i]);
  }

  flushText();
  return blocks;
};

const DefaultTable = ({ rows, components }) => {
  const [header, ...body] = rows;
  return (
    <div className="mei-markdown-table-wrap">
      <table className="mei-markdown-table">
        <thead>
          <tr>{header.map((cell, index) => <th key={index}><ReactMarkdown components={components}>{cell}</ReactMarkdown></th>)}</tr>
        </thead>
        <tbody>
          {body.map((row, rowIndex) => (
            <tr key={rowIndex}>
              {header.map((_, cellIndex) => (
                <td key={cellIndex}>
                  <ReactMarkdown components={components}>{row[cellIndex] || ''}</ReactMarkdown>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

const MarkdownRenderer = ({ content, className = '', components = {}, renderers = {} }) => {
  const Table = renderers.table || DefaultTable;
  const blocks = parseMarkdownBlocks(content);

  return (
    <div className={className}>
      {blocks.map((block, index) => {
        if (block.type === 'table') return <Table key={index} rows={block.rows} components={components} />;
        return <ReactMarkdown key={index} components={components}>{block.content}</ReactMarkdown>;
      })}
    </div>
  );
};

export default MarkdownRenderer;
