/// One of each thing a reply can draw, with made-up numbers.
nonisolated extension SampleData {
    static let visualReply = #"""
    Builds got faster once the cache was on.

    ```chart
    {"type":"line","title":"Build time by day","summary":"Both builds dropped after the cache was turned on March 6.","x":{"values":["2026-03-01","2026-03-02","2026-03-03","2026-03-04","2026-03-05","2026-03-06","2026-03-07","2026-03-08","2026-03-09","2026-03-10","2026-03-11","2026-03-12","2026-03-13","2026-03-14"]},"y":{"unit":"s"},"series":[{"name":"Full build","values":[184,179,188,191,182,140,121,118,null,112,109,111,104,101]},{"name":"Incremental","values":[62,58,64,61,60,41,33,30,31,28,27,29,26,24]}]}
    ```

    Most of what is left is in two packages.

    ```chart
    {"type":"bar","title":"Where the time goes","x":{"label":"Package","values":["Type checking","Desktop renderer bundle","Unit tests","Native modules","Lint"]},"y":{"unit":"s"},"series":[{"name":"Time","values":[41,33,17,7.5,2.4]}]}
    ```

    ```chart
    {"type":"bar","stacked":true,"title":"Test results","x":{"values":["Mon","Tue","Wed","Thu","Fri"]},"y":{"label":"Tests"},"series":[{"name":"Passed","values":[310,322,318,340,351]},{"name":"Skipped","values":[12,12,9,9,4]},{"name":"Failed","values":[21,9,14,3,0]}]}
    ```

    ```chart
    {"type":"area","title":"Memory while indexing","x":{"label":"Minutes","values":[0,1,2,4,8,12,16]},"y":{"unit":"MB"},"series":[{"name":"Memory","values":[120,340,510,690,720,410,180]}]}
    ```

    ```chart
    {"type":"scatter","title":"File size and parse time","x":{"label":"Size in KB","values":[2,5,8,12,14,20,26,33,41,48]},"y":{"unit":"ms"},"series":[{"name":"TypeScript","values":[3,6,9,15,14,24,27,39,44,55]},{"name":"CSS","values":[1,2,3,4,6,6,9,11,12,16]}]}
    ```

    ```chart
    {"type":"bar","title":"Change in bundle size","x":{"values":["Core","Shared","Desktop","Remote"]},"y":{"unit":"%"},"series":[{"name":"This week","values":[-4.2,1.1,-12,3.4]},{"name":"Last week","values":[2.1,0.4,5.5,-1.2]}]}
    ```

    And a first look at the sign-in screen.

    ```html preview height=300 title="Sign in"
    <style>
      .card { max-width: 20rem; margin: 24px auto; padding: 20px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); }
      h1 { margin: 0 0 4px; font-size: 18px; } p { margin: 0 0 16px; color: var(--muted); }
      .field { padding: 9px 12px; margin-bottom: 10px; border: 1px solid var(--border); border-radius: 8px; color: var(--muted); }
      .button { padding: 9px 12px; border-radius: 8px; background: var(--accent); color: var(--accent-foreground); text-align: center; font-weight: 600; }
    </style>
    <div class="card"><h1>Welcome back</h1><p>Sign in to see your notes.</p><div class="field">Email</div><div class="field">Password</div><div class="button">Sign in</div></div>
    ```

    ```chart
    {"type":"bar","title":"One that is wrong","x":{"values":["A","B"]},"series":[{"name":"Count","values":[1]}]}
    ```
    """#
}
