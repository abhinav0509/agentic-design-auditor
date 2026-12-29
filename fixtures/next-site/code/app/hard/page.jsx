import { Avatar, IconButton } from 'fancy-kit';
import { cx } from '../../lib/cx';
import { Dynamic, Unused, Wrapped } from '../../components/Hard';
const cms = '<img src="/x.jpg" class="avatar"><button class="round"></button><a href="/a" class="more"></a>';
export default function Hard() {
  const on = true;
  return (
    <main>
      <h1>Hard</h1>
      <Avatar src="/x.jpg" />
      <IconButton className="round" />
      <Dynamic as="button" className="round" />
      <div dangerouslySetInnerHTML={{ __html: cms }} />
      <img src="/y.jpg" className={cx('pic', on && 'wide')} />
      <img src="/z.jpg" className={cx('pic', !on && 'wide')} />
      <Wrapped><a href="/b" className="more"></a></Wrapped>
      <Wrapped><a href="/c" className="more"></a></Wrapped>
      {on ? <input name="q" /> : <input name="q" className="off" />}
    </main>
  );
}
export function Never() { return <div><img src="/x.jpg" className="avatar" /><button className="round" /><a href="/a" className="more"></a></div>; }
