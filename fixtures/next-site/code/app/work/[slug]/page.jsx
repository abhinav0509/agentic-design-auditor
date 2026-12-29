import Image from 'next/image';
import { work } from '../../../components/work';
export function generateStaticParams() { return work.map(({ slug }) => ({ slug })); }
export default async function Work({ params }) {
  const { slug } = await params;
  const w = work.find((x) => x.slug === slug);
  return (
    <main>
      <h1>{w.title}</h1>
      <Image src={w.cover} width={900} height={500} />
      <Image src="/process.png" width={600} height={300} className="wide" priority />
      <div className="gallery">{[1, 2].map((n) => <img key={n} src={`/${slug}-${n}.jpg`} className="shot" />)}</div>
      <a href="/contact" className="next"><span aria-hidden="true">→</span></a>
      <p dangerouslySetInnerHTML={{ __html: '<img src="/cms.jpg">' }} />
    </main>
  );
}
