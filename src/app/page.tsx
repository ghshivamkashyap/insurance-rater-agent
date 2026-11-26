import { HistoryTable } from "@/components/history-table";
import { UploadPanel } from "@/components/upload-panel";

export default function HomePage() {
  return (
    <div className="space-y-6">
      <UploadPanel />
      <HistoryTable />
    </div>
  );
}
