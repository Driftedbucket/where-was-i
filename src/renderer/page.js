// The open project: the page you left off at.
(function () {
  const view = window.view;
  const { el, setText } = window.dom;
  const $ = (id) => document.getElementById(id);

  window.createPage = function createPage({ onChange, onTodo }) {
    const page = $('page');
    const sections = window.createSections($('sections'), $('contents'), { onChange, onTodo });
    let facts = '';

    return {
      render(state, query) {
        const b = state.current;
        page.hidden = !b;
        if (!b) return page.parentElement.classList.remove('bound');
        page.parentElement.classList.add('bound');
        page.parentElement.style.setProperty('--cloth', view.cover(b.id).cloth);

        setText($('name'), b.name);
        $('name').parentElement.classList.toggle('long', b.name.length > 20);
        const branch = $('branch');
        setText(branch, view.branchName(b));
        branch.title = b.detached ? 'The repo is at a commit, not on a branch' : `Branch ${view.branchName(b)}`;
        const list = view.stateFacts(b);
        const key = JSON.stringify(list);
        if (key !== facts) {
          facts = key;
          $('facts').replaceChildren(...list.map((f) => el('span', `fact ${f.kind}`, f.text)));
        }

        setText($('summary'), b.summary);
        setText($('read-at'), `Read ${view.age(b.readAt, Date.now())}`);
        $('warnings').hidden = !b.warnings.length;
        $('warnings').replaceChildren(...b.warnings.map((w) => el('li', '', w)));

        const done = view.allDone(b);
        $('done').hidden = !done;
        $('contents').hidden = done;
        $('sections').classList.toggle('only-commits', done);
        sections.render(b, query);

        const root = $('root');
        setText(root, view.shortPath(b.root, state.home, state.platform));
        root.title = b.root;
        setText($('remote'), b.remote || 'No remote');
      },
    };
  };
})();
