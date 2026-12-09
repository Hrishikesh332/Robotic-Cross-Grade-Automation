import { Pager } from "@/components/Pager";
import { FoldAll } from "@/components/app/Fold";

export default function StoryLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative mx-auto max-w-5xl px-4 sm:px-8">
      {/* Every part of a story page folds; this opens them all, for presenting or printing. */}
      <FoldAll className="absolute right-4 top-8 sm:right-8" />
      {children}
      <Pager />
    </div>
  );
}
