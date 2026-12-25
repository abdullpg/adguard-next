import qrcode from 'qrcode-generator';
import { createMemo } from 'solid-js';

/** Kode QR sebagai gambar, dibuat di peramban tanpa layanan luar. */
export const Qr = (props: { text: string; label: string }) => {
  const src = createMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(props.text);
    qr.make();

    return qr.createDataURL(5, 20);
  });

  return <img class="encryption__qr" src={src()} alt={props.label} />;
};
