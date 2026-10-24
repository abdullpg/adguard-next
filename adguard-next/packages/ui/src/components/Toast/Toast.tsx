import './Toast.css';

export const Toast = (props: { message: string }) => (
  <div class="toast" role="status">
    {props.message}
  </div>
);
