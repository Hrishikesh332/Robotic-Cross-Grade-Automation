import { Pager } from "@/components/Pager";

export default function StoryLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-8">
      {children}
      <Pager />
    </div>
  );
}
