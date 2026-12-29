'use client';
import Link from 'next/link';
import { useState } from 'react';
const items: { href: string; label: string }[] = [{ href: '/', label: 'Home' }, { href: '/contact', label: 'Contact' }];
export default function Nav() {
  const [open, setOpen] = useState<boolean>(false);
  return (
    <nav className="nav">
      <button className={`burger ${open ? 'open' : ''}`} onClick={() => setOpen(!open)}><svg width="24" height="24"><path d="M0 4h24M0 12h24" /></svg></button>
      {items.map((i) => <Link key={i.href} href={i.href} className="nav-link">{i.label}</Link>)}
      <Link href="/" className="logo"><img src="/logo.svg" width="40" height="40" /></Link>
    </nav>
  );
}
