import { QueueManager, type VideoPlayer } from "./index.js";

/** A fake player that only logs what a real one would do. */
class ConsolePlayer implements VideoPlayer {
  private ended: () => void = () => {};

  load(videoId: string, startSeconds: number): void {
    console.log(`  player: load ${videoId} from ${startSeconds}s`);
  }
  play(): void {
    console.log("  player: resume");
  }
  pause(): void {
    console.log("  player: pause");
  }
  stop(): void {
    console.log("  player: stop");
  }
  onEnded(callback: () => void): void {
    this.ended = callback;
  }
  onError(): void {}

  finishVideo(): void {
    console.log("  player: video ended");
    this.ended();
  }
}

const player = new ConsolePlayer();
const queue = new QueueManager(player);
queue.subscribe(({ status, currentIndex }) => console.log(`  state: ${status}, index ${currentIndex}`));

console.log("Add two videos");
queue.addFromInput("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m5s", "First");
queue.addFromInput("https://youtu.be/9bZkp7q19f0", "Second");

console.log("Play");
queue.play();

console.log("Adhan starts");
queue.beginInterruption();

console.log("Adhan ends");
queue.endInterruption();

console.log("First video finishes");
player.finishVideo();

console.log("Last video finishes");
player.finishVideo();
