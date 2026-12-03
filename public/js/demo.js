/* Demo mode: ?demo=1&mode=dev with optional &provider=claude|codex|antigravity. */
var Q=new URLSearchParams(location.search), DEMO=Q.has('demo');
if(DEMO){
  window.fetch=function(u){
    var now=Date.now(),iso=function(ms){return new Date(now+ms).toISOString()},body={};
    if(/\/data/.test(u)){
      var cl={fiveHour:52,sevenDay:17,resets:{fiveHour:iso(2.2*3600e3),sevenDay:iso(3.4*864e5)},fetchedAt:iso(-20e3),state:'ok',stale:false,
        eta:{fiveHour:{status:'safe',ms:null},sevenDay:{status:'safe',ms:null}},project:'my-project',lastActivity:iso(-2*60e3),
        breakdown:[{name:'Claude Code',pct:17},{name:'Chats',pct:0}],models:[],
        activity:{today:{msgs:96,out:62000,inp:640000,cache:12200000,sessions:2,projects:[{name:'my-project',msgs:72}]},week:{msgs:607,out:522000,inp:2050000,cache:159500000,sessions:5,projects:[]},
        byModel:[{model:'claude-sonnet-5-5',todayMsgs:90,todayOut:60000,weekMsgs:582,weekOut:510000}]}};
      var ag={fiveHour:28,sevenDay:11,resets:{fiveHour:iso(3.5*3600e3),sevenDay:iso(5.1*864e5)},fetchedAt:iso(-15e3),state:'ok',stale:false,
        eta:{fiveHour:{status:'safe',ms:null},sevenDay:{status:'safe',ms:null}},project:'usage-panel',lastActivity:iso(-45e3),
        planTier:'Pro',contextPct:18,costUsd:0.42,activeModel:'Gemini 4 Neon (High)',
        breakdown:[{name:'Gemini 5h',pct:28},{name:'Gemini Weekly',pct:11},{name:'Claude Weekly',pct:4}],
        models:[{name:'Gemini 5h',pct:28,reset:iso(3.5*3600e3)},{name:'Gemini Weekly',pct:11,reset:iso(5.1*864e5)},{name:'Claude Weekly',pct:4,reset:iso(5.1*864e5)}],
        activity:{today:{msgs:42,out:38400,inp:412000,cache:3100000,sessions:3,projects:[]},week:{msgs:214,out:198000,inp:1840000,cache:18400000,sessions:6,projects:[]},
        byModel:[{model:'gemini-4-neon-high',todayMsgs:28,todayOut:29200,weekMsgs:150,weekOut:152000},{model:'gemini-4-hydrogen',todayMsgs:14,todayOut:9200,weekMsgs:64,weekOut:46000}]}};
      var cd={fiveHour:32,sevenDay:64,resets:{fiveHour:iso(3*3600e3),sevenDay:iso(4*864e5)},
        fetchedAt:iso(-20e3),state:'ok',stale:false,
        models:[{name:'Additional Codex quota',minutes:300,pct:28,reset:iso(3*3600e3)}]};
      body=Object.assign({},cl,{providers:{claude:cl,codex:cd,antigravity:ag}});
    }else if(/\/context/.test(u)){
      var dp=Q.get('provider')||'claude';
      body={helper:true,app:dp,windowTitle:'pocket-oracle — Visual Studio Code',devProvider:dp,recentProvider:dp,locked:false,idleSec:3,
        mic:Q.has('mic'),micMuted:false,
        devices:{
          out:[{id:'demo-out-1',name:'Speakers (Realtek Audio)',active:true},{id:'demo-out-2',name:'Headphones (WH-1000XM5)',active:false}],
          in:[{id:'demo-in-1',name:'Microphone (ME6S)',active:true},{id:'demo-in-2',name:'Microphone (USB Camera)',active:false}]
        },
        git:{branch:'main',dirty:3,ahead:1,behind:0},
        gitByProvider:{claude:{branch:'main',dirty:3,ahead:1,behind:0},antigravity:{branch:'antigravity_usage',dirty:2,ahead:0,behind:0}},
        vol:{level:40,muted:false},
        media:{title:'Midnight City',artist:'M83',album:"Hurry Up, We're Dreaming",status:'Playing',pos:83,end:243}};
      if(Q.get('mode')==='permission'){body.ask={id:'demo:p',kind:'permission',tool:'Bash',where:'my-project',
        detail:'# Remove build output\nrm -rf dist node_modules/.cache',options:[{label:'Yes',tone:'allow'}].concat(Q.has('norule')?[]:[
          {label:"Yes, and don't ask again for: rm -rf dist *",tone:'allow'},{label:'Yes, and switch to auto mode',tone:'allow'}]).concat([{label:'No',tone:'deny'}])};body.askWaiting=Q.has('queue')?2:0}
      if(Q.get('mode')==='question'){body.ask={id:'demo:1',kind:'question',questions:[
        {question:'Which database should the panel use?',header:'Database',multiSelect:false,options:[
          {label:'PostgreSQL',description:'Relational, strong consistency'},{label:'SQLite',description:'Embedded, zero setup'},{label:'MongoDB',description:'Document store'}]}]};
        if(Q.has('multi'))body.ask.questions.push({question:'Which sections should the report include?',header:'Sections',multiSelect:true,options:[
          {label:'Summary',description:'One-paragraph overview'},{label:'Charts',description:''},{label:'Raw data',description:'Full tables'}]});}
      if(body.ask)body.ask.provider=dp; // which AI raised the ask: changes only the wording
      if(Q.get('mode')==='commit')body.commit=Q.has('done')
        ?{active:false,done:true,since:now,provider:dp,action:'pr',step:'Opening PR',summary:'Committed 3 chunks, pushed feat/commit-status, opened PR #42 into main.'}
        :{active:true,done:false,since:now,provider:dp,action:'pr',step:'Committing'};}
    else if(/\/laptop/.test(u))body={cpu:12,mem:{total:34359738368,free:15032385536},uptime:3*86400+7200,battery:{pct:87,charging:true}};
    else if(/\/skills/.test(u)){
      var skip=(Q.get('noskills')||'').split(',').reduce(function(m,k){if(k)m[k.trim()]=1;return m},{});
      body={byProvider:{
        antigravity:skip.antigravity?[]:[
          {name:'commit',description:'Analyze uncommitted changes and group them into atomic Conventional Commits.',source:'user',group:null,runnable:false},
          {name:'generate-pr',description:'Move local changes to a new branch, commit, push, and open a GitHub PR.',source:'user',group:null,runnable:false},
          {name:'smart-commit',description:'Split outstanding Git changes into cohesive commits and optionally push or open a PR.',source:'shared',group:null,runnable:false},
          {name:'easy-commit',description:'One tap: split messy changes into clean commits, push, PR, or merge.',source:'plugin',group:'easy-commit',runnable:true},
          {name:'chrome-devtools',description:'Use Chrome DevTools via MCP for debugging, performance, and automation.',source:'plugin',group:'chrome-devtools-plugin',runnable:false},
          {name:'antigravity-guide',description:'Reference and quick guide for Google Antigravity CLI, IDE, and customizations.',source:'builtin',group:null,runnable:false}
        ],
        codex:skip.codex?[]:[
          {name:'audible-agent-notify',description:'Play an audio chime when a long-running agent turn completes.',source:'user',group:null,runnable:false},
          {name:'caveman',description:'Ultra-compressed communication mode that keeps full technical accuracy.',source:'user',group:null,runnable:false},
          {name:'smart-commit',description:'Split outstanding Git changes into cohesive commits and optionally push or open a PR.',source:'shared',group:null,runnable:false},
          {name:'skill-creator',description:'Create and validate new Codex skills.',source:'system',group:null,runnable:false}
        ],
        claude:skip.claude?[]:[
          {name:'easy-commit',description:'Analyze uncommitted changes, split into logical commits, and optionally push, PR, or merge.',source:'user',group:null,runnable:true},
          {name:'graphify',description:'Build and query a code knowledge graph for faster repository navigation.',source:'user',group:null,runnable:false},
          {name:'unslop',description:'Audit and clean up AI-generated boilerplate and over-engineered code.',source:'user',group:null,runnable:false}
        ]
      }};
    }
    return Promise.resolve({ok:true,json:function(){return Promise.resolve(body)}});
  };
}
