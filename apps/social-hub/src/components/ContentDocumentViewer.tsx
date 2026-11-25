import React from 'react';
import type { ReadableContentDocument } from '../services/hub-controller.js';
import type { TranslateFn } from '../i18n/index.js';
import { MarkdownRenderer } from './MarkdownRenderer.js';
import { VideoPlayerBox } from './VideoPlayerBox.js';

interface ContentDocumentViewerProps {
  readonly doc: ReadableContentDocument;
}

export function getDocumentHeading(doc: ReadableContentDocument, t?: TranslateFn): string {
  if ('bookTitle' in doc) return `《${doc.bookTitle}》 — ${doc.bookAuthor}`;
  if ('title' in doc) return doc.title;
  return t ? t('viewer.shortPostHeading') : '短帖动态';
}

export const ContentDocumentViewer: React.FC<ContentDocumentViewerProps> = ({ doc }) => {
  if ('videoUri' in doc) {
    return (
      <div className="doc-video-view">
        <VideoPlayerBox
          videoUri={doc.videoUri}
          orientation={doc.orientation}
          {...(doc.posterUri ? { posterUri: doc.posterUri } : {})}
          title={doc.title}
        />
        {doc.descriptionMarkdown.trim() && (
          <div style={{ marginTop: 14 }}>
            <MarkdownRenderer content={doc.descriptionMarkdown} />
          </div>
        )}
      </div>
    );
  }

  if ('bodyMarkdown' in doc) {
    return (
      <div className="doc-post-view">
        <MarkdownRenderer content={doc.bodyMarkdown} />
        {doc.mediaItems.length > 0 && (
          <div className={doc.mediaItems.length === 1 ? 'post-media-grid single' : 'post-media-grid'}>
            {doc.mediaItems.map((m, idx) =>
              m.mimeType.startsWith('video/') ? (
                <VideoPlayerBox key={idx} videoUri={m.uri} orientation="landscape" title={m.name} />
              ) : m.mimeType.startsWith('image/') ? (
                <img key={idx} src={m.uri} alt={m.name} className="post-grid-img" loading="lazy" />
              ) : (
                <a key={idx} href={m.uri} target="_blank" rel="noreferrer" className="md-link">
                  📎 {m.name}
                </a>
              )
            )}
          </div>
        )}
      </div>
    );
  }

  if ('markdownBody' in doc) {
    return <MarkdownRenderer content={doc.markdownBody} />;
  }

  if ('books' in doc) {
    return (
      <div>
        <p>{doc.description}</p>
        <ul className="simple-item-list">
          {doc.books.map((b, idx) => (
            <li key={idx}>
              <strong>《{b.title}》</strong> — {b.author} ({b.status})
              {b.comment ? ` · ${b.comment}` : ''}
            </li>
          ))}
        </ul>
      </div>
    );
  }

  if ('captionMarkdown' in doc) {
    return (
      <div className="doc-post-view">
        <MarkdownRenderer content={doc.captionMarkdown} />
        {doc.mediaItems.length > 0 && (
          <div className={doc.mediaItems.length === 1 ? 'post-media-grid single' : 'post-media-grid'}>
            {doc.mediaItems.map((m, idx) =>
              m.mimeType.startsWith('image/') ? (
                <img key={idx} src={m.uri} alt={m.name} className="post-grid-img" loading="lazy" />
              ) : (
                <a key={idx} href={m.uri} target="_blank" rel="noreferrer" className="md-link">
                  📎 {m.name}
                </a>
              )
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div>
      {doc.highlights.map((h, idx) => (
        <blockquote key={idx} className="md-quote">
          “{h.quote}”
        </blockquote>
      ))}
      <MarkdownRenderer content={doc.markdownReview} />
    </div>
  );
};
