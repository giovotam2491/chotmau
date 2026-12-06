import { Component, createRef, type ReactNode } from 'react';

interface Props { id: string; className: string; children: ReactNode }
interface Snapshot { positions: Map<string, Position>; height: number }
interface Position { node: HTMLElement; top: number; left: number; width: number; height: number }

// Snapshot before React removes rows, including their current position mid-animation.
export class MotionList extends Component<Props> {
  private list = createRef<HTMLDivElement>();
  private exits = createRef<HTMLDivElement>();
  private animations = new Set<Animation>();

  private preference = window.matchMedia('(prefers-reduced-motion: reduce)');
  private onPreferenceChange = () => {
    if (this.preference.matches) this.cancel();
  };

  componentDidMount() {
    this.preference.addEventListener('change', this.onPreferenceChange);
  }

  getSnapshotBeforeUpdate() {
    const list = this.list.current;
    if (!list?.offsetWidth || this.preference.matches) return null;
    const positions = new Map<string, Position>();
    for (const node of list.querySelectorAll<HTMLElement>(':scope > [data-project-id]')) {
      const {top, left, width, height} = node.getBoundingClientRect();
      positions.set(node.dataset.projectId!, {node, top, left, width, height});
    }
    return {positions, height: this.list.current!.parentElement!.getBoundingClientRect().height};
  }

  private cancel() {
    for (const animation of this.animations) animation.cancel();
    this.animations.clear();
    this.exits.current?.replaceChildren();
  }

  componentWillUnmount() {
    this.preference.removeEventListener('change', this.onPreferenceChange);
    this.cancel();
  }

  componentDidUpdate(_: Props, __: unknown, snapshot: Snapshot | null) {
    const list = this.list.current!;
    if (!snapshot) { this.cancel(); return; }
    const before = snapshot.positions;
    const rows = Array.from(list.querySelectorAll<HTMLElement>(':scope > [data-project-id]'));
    const previous = Array.from(before.values());
    if (rows.length === before.size && rows.every((row, i) => row === previous[i].node)) return;
    this.cancel();
    const origin = this.exits.current!.getBoundingClientRect();
    const positions = rows.map(node => ({node, top: node.getBoundingClientRect().top}));
    const play = (node: HTMLElement, frames: Keyframe[], exit = false) => {
      const animation = node.animate(frames, {duration: exit ? 130 : 240, easing: 'cubic-bezier(.2,.85,.28,1)'});
      this.animations.add(animation);
      animation.onfinish = () => { this.animations.delete(animation); if (exit) node.remove(); };
    };
    const shell = list.parentElement!;
    const height = list.getBoundingClientRect().height;
    if (Math.abs(height - snapshot.height) > 1) {
      play(shell, [{height: snapshot.height + 'px'}, {height: height + 'px'}]);
    }
    for (const {node, top} of positions) {
      const id = node.dataset.projectId!;
      const old = before.get(id);
      before.delete(id);
      if (!old) play(node, [{opacity: 0, translate: '0 5px'}, {opacity: 1, translate: '0 0'}]);
      else if (Math.abs(old.top - top) > 1) play(node, [{translate: '0 ' + (old.top - top) + 'px'}, {translate: '0 0'}]);
    }
    for (const {node, top, left, width, height} of before.values()) {
      Object.assign(node.style, {position: 'absolute', top: top-origin.top+'px', left: left-origin.left+'px', width: width+'px', height: height+'px'});
      this.exits.current!.append(node);
      play(node, [{opacity: 1}, {opacity: 0, translate: '0 -4px'}], true);
    }
  }

  render() {
    return <div className="motion-list-shell"><div ref={this.list} className={this.props.className} id={this.props.id}>{this.props.children}</div>
      <div ref={this.exits} className="motion-list-exits" aria-hidden="true" inert /></div>;
  }
}
