// Small original alignment-game fixture with orthogonal changes for the simulated provider.
export function alignment({ cartoon = false, removal = false, title = "Pions en orbite" } = {}) {
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${title}</title>
  <style>
    #board { display:grid;grid-template-columns:repeat(4,2rem); }
    #board span { height:2rem;text-align:center; }
    ${cartoon ? "@keyframes cartoon{from{transform:translateY(-2rem) scale(.6)}to{transform:none}} .landing{animation:cartoon .6s}" : ""}
  </style></head><body>
  <h1>${title}</h1><p id="turn" role="status"></p><div id="board"></div>
  <nav>${[1,2,3,4].map(n => '<button data-column="' + (n-1) + '">Colonne ' + n + '</button>').join("")}</nav>
  ${removal ? '<button id="remove">Retirer le premier rouge</button>' : ""}
  <button id="reset">Réinitialiser</button>
  <script>
    const cols=[...document.querySelectorAll('[data-column]')], board=document.querySelector('#board');
    const status=document.querySelector('#turn'), remove=document.querySelector('#remove');
    let cells, player, finished, removed, timer, first, landing;
    function draw(){
      status.textContent=finished||('Tour '+(player==='🔴'?'joueur':'ordinateur'));
      board.replaceChildren();
      for(let r=3;r>=0;r--) for(let c=0;c<4;c++){
        const cell=document.createElement('span');
        cell.id='cell-'+r+'-'+c;
        cell.textContent=cells[c][r]||'·';
        if (landing?.[0]===c&&landing[1]===r) cell.className='landing';
        board.append(cell);
      }
      for(const button of cols) button.disabled=!!finished||player!=='🔴'||cells[button.dataset.column].length===4;
      if(remove) remove.disabled=!!finished||player!=='🔴'||removed||first===undefined;
    }
    function drop(c){
      cells[c].push(player);
      if(player==='🔴'){ first??=c; landing=[c,cells[c].length-1]; }
      const wins=[...[0,1,2,3].map(c=>cells[c]),...[0,1,2,3].map(r=>cells.map(col=>col[r])),
        cells.map((col,c)=>col[c]),cells.map((col,c)=>col[3-c])].some(line=>line.length===4&&line.every(token=>token===player));
      if(wins) finished=player==='🔴'?'Victoire rouge':'Victoire jaune';
      else if(cells.every(col=>col.length===4)) finished='Égalité';
    }
    for(const button of cols) button.onclick=()=>{
      drop(Number(button.dataset.column));
      if(!finished){
        player='🟡';
        timer=setTimeout(()=>{
          const next=[3,2,1,0].find(c=>cells[c].length<4);
          drop(next);player='🔴';draw();
        },300);
      }
      draw();
    };
    if(remove) remove.onclick=()=>{ const index=cells[first].indexOf('🔴'); cells[first].splice(index,1); removed=true; landing=null; draw(); };
    function reset(){clearTimeout(timer);cells=[[],[],[],[]];player='🔴';removed=false;finished='';first=undefined;landing=null;draw();}
    document.querySelector('#reset').onclick=reset;
    reset();
  </script></body></html>`;
}
