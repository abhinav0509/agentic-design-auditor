import Image from 'next/image';
import Link from 'next/link';
export function Card({ slug, title, cover, small }) {
  return (
    <article className={small ? 'card small' : 'card'}>
      <Link href={`/work/${slug}`} className="cover"><Image src={cover} width={320} height={200} className="cover-img" /></Link>
      <h3 className="card-title">{title}</h3>
      <p className="muted">Case study</p>
    </article>
  );
}
