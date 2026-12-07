import { getPocketManager } from '@parity/product-sdk-host';

const text = (value) => ({ tag: 'Text', value: { props: { style: 'TitleMediumRegular', color: 'FgPrimary' }, modifiers: [],
  children: [{ tag: 'String', value: { text: value } }] } });

export const preview = text('DotVerse Knowledge Card');

export async function startPocketWorker() {
  const pocket = await getPocketManager();
  if (!pocket) return;
  pocket.drawCard('dotverse-space-card', (send) => send({ tag: 'Column', value: {
    props: {}, modifiers: [], children: [text('DotVerse Knowledge Card'), text('Live DotVerse Pocket worker')],
  } }));
}
