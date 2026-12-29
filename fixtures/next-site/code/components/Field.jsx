export function Field({ name, hint, type = 'text' }) {
  return <div className="field"><input type={type} name={name} placeholder={hint} /></div>;
}
