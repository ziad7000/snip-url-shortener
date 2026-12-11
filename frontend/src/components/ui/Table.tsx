/* eslint-disable react-refresh/only-export-components */
import type { ReactNode } from "react";
import styles from "./Table.module.css";

export function TableFrame({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`${styles.frame} ${className}`}>{children}</div>;
}

export { styles as tableStyles };
