import { Card, Empty } from "../../components/Primitives.jsx";
import { bookmarks } from "./data.js";

// Starter entry for the bookmark exercise. Replace the placeholder with the requested UI.
export default function BookmarksExercise() {
  return (
    <Card title="书签">
      {bookmarks.length === 0 ? <Empty>还没有书签</Empty> : <ul>{bookmarks.map((item) => <li key={item.id}>{item.title}</li>)}</ul>}
    </Card>
  );
}
