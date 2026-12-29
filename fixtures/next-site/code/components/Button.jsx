export function Button({ kind = 'plain', children, ...rest }) {
  return <button className={'btn btn-' + kind} {...rest}>{children}</button>;
}
export function CloseButton(props) {
  return <button type="button" className="close" {...props} />;
}
