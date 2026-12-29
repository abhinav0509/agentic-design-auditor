import { Card } from '../components/Card';
import { Button, CloseButton } from '../components/Button';
import { work } from '../components/work';
export default function Home() {
  return (
    <main>
      <section className="hero">
        <h1>Ada Rao</h1>
        <img src="/portrait.jpg" className="portrait" width="300" height="300" />
        <img src="/badge.png" width="80" height="80" />
        <p className="muted">Designer of calm things.</p>
      </section>
      {work.map((w) => <Card key={w.slug} {...w} />)}
      <Button kind="big"><svg width="10" height="10" /></Button>
      <CloseButton />
      <div className="strip"><img src="/one.jpg" /><img src="/two.jpg" /><img src="/one.jpg" /></div>
    </main>
  );
}
