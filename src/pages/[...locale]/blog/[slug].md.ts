import type { APIRoute } from "astro";
import { loadPosts } from "@/data/posts";
import { DEFAULT_LOCALE } from "@/i18n/locales";

export async function getStaticPaths() {
  return (await loadPosts()).map(({ slug, locale, alternate }) => ({
    params: { slug, locale: locale === DEFAULT_LOCALE ? undefined : locale },
    props: { alternate },
  }));
}

export const GET: APIRoute<{ alternate: string }> = ({ props }) =>
  new Response(props.alternate, {
    headers: { "content-type": "text/markdown; charset=utf-8" },
  });
