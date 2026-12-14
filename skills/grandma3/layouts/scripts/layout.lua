-- Local onPC job helper, not a pool plugin. Returns a function. Default is read-only.
local function integer(n) return type(n)=='number' and n==math.floor(n) end
local function signed(n) return n >= 32768 and n - 65536 or n end
local function nearest(n) return math.floor(n+.5) end
local function bounds(e) return {signed(e.PosX),signed(e.PosY),e.Width,e.Height} end
local function equal(a,b) for i=1,4 do if a[i]~=b[i] then return false end end;return true end
local function unique(address)
  local hits=ObjectList(address)
  if hits and #hits==1 then return hits[1] end
end

local function readPlan(path)
  local f=assert(io.open(path,'r'));local text=f:read('*a');f:close()
  local lines={};for line in text:gmatch('[^\r\n]+') do lines[#lines+1]=line end
  assert(lines[1]=='MA3-PLOT-PLAN\t1','unrecognized plan')
  local x,y,w,h=assert(lines[2]):match('^canvas\t(-?%d+)\t(-?%d+)\t(%d+)\t(%d+)$')
  assert(h,'bad canvas record');local rows={}
  for i=3,#lines do
    local id,role,kind,px,py,s=lines[i]:match('^fixture\t(%d+)\t(%a+)\t(%a+)\t(-?%d+)\t(-?%d+)\t(%d+)$')
    id=tonumber(id);assert(id and id>0 and not rows[id] and (role=='moving' or role=='practical') and (kind=='plot' or kind=='note'),'bad plan row '..i)
    rows[id]={role=role,box={tonumber(px),tonumber(py),tonumber(s),tonumber(s)}}
  end
  return tonumber(x),tonumber(y),tonumber(w),tonumber(h),rows
end

local function inventory(l)
  local items={}
  for _,e in ipairs(l:Children()) do
    local id=e.ID;local o=e.Object
    assert(integer(id) and id>0 and not items[id] and o and o:ToAddr()=='Fixture '..id and e.Lock=='',
      'non-fixture, duplicate, subfixture or locked element: '..e:ToAddr()..'; preserve it, do not use this helper on a mixed layout')
    items[id]={e=e,obj=o,old=bounds(e)}
  end
  return items
end

local function resizeRows(current,cx,cy,ow,oh,settings)
  local w,h=ow,oh;if settings.canvas then w,h=table.unpack(settings.canvas) end
  assert(integer(w) and integer(h) and w*oh==h*ow,'canvas and artwork must keep their aspect ratio')
  assert(not (settings.side and settings.sizes),'use side or sizes, not both')
  local scale=w/ow;local moving={};local pan,tilt=GetAttributeIndex('Pan'),GetAttributeIndex('Tilt')
  for _,r in pairs(current) do
    local ft=assert(r.obj.FixtureType):Index();local si=tonumber(r.obj.SubfixtureIndex)
    if si and ((pan and GetUIChannelIndex(si,pan)) or (tilt and GetUIChannelIndex(si,tilt))) then moving[ft]=true end
  end
  local rows={}
  for id,r in pairs(current) do
    local ft=r.obj.FixtureType:Index();local role=(settings.typeRoles or {})[ft] or (moving[ft] and 'moving' or 'practical')
    assert(role=='moving' or role=='practical','invalid type override: '..ft)
    local side=settings.side or (settings.sizes or {})[role];assert(integer(side) and side>=3,'specify an absolute side for '..role)
    local x,y,sw,sh=table.unpack(r.old)
    rows[id]={role=role,box={nearest(cx+(x+sw/2-cx)*scale-side/2),nearest(cy+(y+sh/2-cy)*scale-side/2),side,side}}
  end
  return w,h,rows
end

return function(q)
  assert(type(q)=='table' and integer(q.layout) and q.layout>0 and type(q.name)=='string' and type(q.appearance)=='string','specify layout number, exact name and canvas appearance name')
  assert(integer(q.pool) and q.pool>0,'specify the intended DataPool number as pool')
  assert((q.plan~=nil)~=(q.resize~=nil),'specify exactly one of plan or resize')
  assert(not q.assign or q.plan,'assignment is only for a registered plan')
  local poolAddress=string.format('DataPool %d',q.pool)
  local address=string.format('%s Layout %d',poolAddress,q.layout)
  local pool=assert(unique(poolAddress),'DataPool missing or ambiguous: '..poolAddress)
  assert(DataPool()==pool,'selected DataPool does not match '..poolAddress)
  local l=assert(unique(address),'layout missing or ambiguous: '..address)
  local appearance=l.CanvasAppearance
  assert(l==pool.Layouts[q.layout] and l.Name==q.name and appearance and appearance.Name==q.appearance and l.Lock=='',
    'wrong layout, appearance or lock: '..address)
  local image=appearance.Image
  local cx,cy,ow,oh=signed(l.PositionX),signed(l.PositionY),l.DimensionW,l.DimensionH
  assert(ow>0 and oh>0,'layout needs an existing canvas')
  local function checkTarget(w,h)
    assert(DataPool()==pool and unique(address)==l,'selected DataPool or layout changed: '..address)
    assert(l.Name==q.name and l.Lock=='' and l.CanvasAppearance==appearance and appearance.Name==q.appearance and appearance.Image==image,
      'layout name, appearance, image or lock changed: '..address)
    assert(signed(l.PositionX)==cx and signed(l.PositionY)==cy and l.DimensionW==w and l.DimensionH==h,
      'canvas center or dimensions differ from the expected geometry: '..address)
  end
  local current=inventory(l)
  local w,h,rows
  if q.plan then
    local px,py;px,py,w,h,rows=readPlan(q.plan);assert(px==cx and py==cy,'plan and live canvas origins disagree')
  else w,h,rows=resizeRows(current,cx,cy,ow,oh,q.resize) end
  assert(w>0 and h>0 and w<=14000 and h<=14000 and (w*oh==h*ow),'unsupported canvas size/aspect')
  if w~=ow or h~=oh then assert(q.from and q.from[1]==ow and q.from[2]==oh,'pass the observed from={width,height} before changing canvas size') end
  for id in pairs(current) do assert(rows[id],'unplanned existing fixture '..id..'; nothing changed') end
  local ids,missing={},{};local gap=q.gap or 1;assert(integer(gap) and gap>=0,'invalid gutter')
  for id,r in pairs(rows) do
    local x,y,s,t=table.unpack(r.box);assert(integer(s) and s==t and s>=3 and x>=cx-w/2 and y>=cy-h/2 and x+s<=cx+w/2 and y+s<=cy+h/2,'invalid/off-canvas square: '..id)
    for _,j in ipairs(ids) do local b=rows[j].box;assert(x+s+gap<=b[1] or b[1]+b[3]+gap<=x or y+s+gap<=b[2] or b[2]+b[4]+gap<=y,'overlap/gutter: '..id..' and '..j..'; no writes') end
    ids[#ids+1]=id
    if not current[id] then
      assert(q.assign==true,'FID '..id..' needs explicit assignment');local fixture=unique('Fixture '..id)
      assert(fixture and tonumber(fixture.FID)==id and fixture:ToAddr()=='Fixture '..id,'FID missing or ambiguous in current patch: '..id)
      missing[#missing+1]=id
    end
  end
  assert(#ids>0,'no fixture targets');table.sort(ids);table.sort(missing)
  local summary=string.format('%s (%s / %s): %dx%d, %d squares, %d new assignments',address,pool.Name,l.Name,w,h,#ids,#missing)
  checkTarget(ow,oh)
  if q.apply~=true then return 'CHECK ONLY | '..summary end
  local undo=assert(CreateUndo('Plot layout: '..address..' '..l.Name));local function cmd(c)
    local r=Cmd(c,undo);assert(tostring(r):upper():match('^OK'),c..' => '..tostring(r))
  end
  local function set(addr,prop,v) cmd(string.format('Set %s Property %q %q',addr,prop,tostring(v))) end
  local ok,err=xpcall(function()
    if ow~=w then set(address,'DimensionW',w) end;if oh~=h then set(address,'DimensionH',h) end
    checkTarget(w,h)
    for i=1,#missing,20 do
      local chunk={};for j=i,math.min(i+19,#missing) do chunk[#chunk+1]=missing[j] end
      cmd('Assign Fixture '..table.concat(chunk,' + ')..' At '..address)
    end
    local now=inventory(l);assert(l:Count()==#ids,'layout contents changed during assignment')
    for j,id in ipairs(ids) do
      local item=assert(now[id],'missing link '..id);local e=item.e;local was=current[id];local old=bounds(e);local target=rows[id].box
      assert(e.Object==item.obj and e.Object:ToAddr()=='Fixture '..id and e.Lock=='' and (not was or (e==was.e and item.obj==was.obj and equal(old,was.old))),
        'fixture edited during operation: '..id)
      local a=address..'.'..e:Index()
      assert(unique(a)==e,'qualified element address no longer resolves to FID '..id..': '..a)
      for k,prop in ipairs{'PosX','PosY','Width','Height'} do if old[k]~=target[k] then set(a,prop,target[k]) end end
      if q.readouts==true then
        if rows[id].role=='moving' and not e.VisibilityID then set(a,'VisibilityID','Visible') end
        if not e.VisibilityBar then set(a,'VisibilityBar','Visible') end
        if not e.VisibilityValue then set(a,'VisibilityValue','Visible') end
      end
      assert(equal(bounds(e),target),'geometry not accepted: '..id)
      if j%32==0 and j<#ids then
        coroutine.yield(.015)
        checkTarget(w,h)
      end
    end
    -- Another operator may have changed a completed element while this job yielded.
    checkTarget(w,h)
    local final=inventory(l)
    assert(l:Count()==#ids,'layout contents changed before final readback')
    for _,id in ipairs(ids) do
      local result=final[id];local target=rows[id]
      assert(result and result.e==now[id].e and result.obj==now[id].obj and equal(result.old,target.box),
        'fixture link or geometry differs at final readback: '..id)
      if q.readouts==true then
        local e=result.e
        assert(e.VisibilityBar and e.VisibilityValue and (target.role~='moving' or e.VisibilityID),
          'requested bar, value or ID display differs at final readback: '..id)
      end
    end
  end,debug.traceback)
  local closed=CloseUndo(undo);if not ok then error('Stopped; changes may be partial. Inspect this Oops group before any retry. '..tostring(err)) end
  assert(closed==true,'undo group closure unconfirmed; changes may have been applied. Inspect before retrying.')
  return 'APPLIED | '..summary
end
