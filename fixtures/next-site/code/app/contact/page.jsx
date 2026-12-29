import { Field } from '../../components/Field';
export default function Contact() {
  return (
    <main>
      <h1>Contact</h1>
      <form><Field name="who" hint="Your name" /><Field name="mail" hint="Your email" type="email" />
        <select name="topic"><option>Work</option></select><textarea name="message" rows={4} />
        <button className="send" type="submit"><img src="/send.svg" /></button></form>
    </main>
  );
}
