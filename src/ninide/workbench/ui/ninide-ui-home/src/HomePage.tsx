import { HomeHeader } from "./HomeHeader";
import { HomeComposer } from "./HomeComposer";

export function HomePage() {
  const handleSend = (text: string) => {
    console.log("Send:", text);
  };

  return (
    <div className="wb-home-page">
      <HomeHeader />
      <HomeComposer onSend={handleSend} />
    </div>
  );
}
