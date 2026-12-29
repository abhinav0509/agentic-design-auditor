export function Dynamic({ as: Tag = 'div', ...p }) { return <Tag {...p} />; }
export function Unused() { return <img src="/x.jpg" className="avatar" />; }
export function Wrapped({ children }) { return <section className="w">{children}</section>; }
