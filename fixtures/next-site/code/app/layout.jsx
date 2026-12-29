import Nav from '../components/Nav';
import './site.css';
export const metadata = { title: 'Ada Rao, designer' };
export default function Layout({ children }) {
  return (
    <html>
      <body className="page">
        <Nav />
        {children}
        <footer className="foot">
          <a href="https://www.instagram.com/example" className="icon"><svg width="20" height="20"><circle cx="10" cy="10" r="8" /></svg></a>
          <a href="https://www.linkedin.com/in/example" className="icon"><svg width="20" height="20"><rect width="16" height="16" /></svg></a>
        </footer>
      </body>
    </html>
  );
}
