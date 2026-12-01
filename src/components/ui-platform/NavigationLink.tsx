"use client";
import Link from "next/link";
import { useState, type ComponentProps } from "react";

/** Warm only the navigation the user intends to open, not every protected page at once. */
export function NavigationLink(props: ComponentProps<typeof Link>) {
  const [intent, setIntent] = useState(false);
  const streamed = typeof props.href === "string" && (props.href === "/" || props.href === "/dashboard" || props.href.startsWith("/results"));
  return <Link {...props} prefetch={intent ? streamed ? null : true : false}
    onMouseEnter={event => { setIntent(true); props.onMouseEnter?.(event); }}
    onFocus={event => { setIntent(true); props.onFocus?.(event); }}
    onTouchStart={event => { setIntent(true); props.onTouchStart?.(event); }} />;
}
