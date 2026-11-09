import { renderToStaticMarkup } from 'react-dom/server';
import { Story } from './Story';

/** The poster both designs show before the script runs, and without it: the post held and moved to Buffer drafts. */
export function posterHtml(): string {
  return renderToStaticMarkup(
    <>
      <div className="demo-poster demo-poster-wide">
        <Story theme="dark" still only="wide" />
      </div>
      <div className="demo-poster demo-poster-compact">
        <Story theme="dark" still only="compact" />
      </div>
    </>,
  );
}
