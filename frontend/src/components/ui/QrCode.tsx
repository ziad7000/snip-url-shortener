import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { Button } from "./Button";
import { Skeleton } from "./Skeleton";
import styles from "./QrCode.module.css";

export interface QrCodeProps {
  value: string;
  filename?: string;
  size?: number;
  showDownload?: boolean;
}

export function QrCode({
  value,
  filename = "short-link-qr.png",
  size = 136,
  showDownload = true,
}: QrCodeProps) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    import("qrcode")
      .then((QRCode) =>
        QRCode.toDataURL(value, {
          width: size * 2,
          margin: 1,
          color: {
            dark: "#141414",
            light: "#ffffff",
          },
          errorCorrectionLevel: "M",
        }),
      )
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl(null);
      });
    return () => {
      active = false;
    };
  }, [value, size]);

  const handleDownload = () => {
    if (!dataUrl) return;
    const anchor = document.createElement("a");
    anchor.href = dataUrl;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  };

  return (
    <div className={styles.wrapper}>
      <div className={styles.box}>
        {dataUrl ? (
          <img
            src={dataUrl}
            alt={`QR code for ${value}`}
            width={size}
            height={size}
            className={styles.image}
          />
        ) : (
          <Skeleton width={size} height={size} />
        )}
      </div>
      {showDownload && (
        <Button variant="ghost" size="sm" onClick={handleDownload} disabled={!dataUrl}>
          <Download size={14} strokeWidth={1.5} aria-hidden="true" />
          <span>Download PNG</span>
        </Button>
      )}
    </div>
  );
}
