export const dynamicParams = false;

export function generateStaticParams() {
  return ["devices", "workloads", "performance", "activity"].map((section) => ({ section }));
}

export default function LiveSection() {
  return null;
}
