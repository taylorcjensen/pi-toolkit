-- grandMA3 2.5.1.1 worked pattern; this is a template, not a startup script.
-- Resolve these values in the destination show. Use an exact station name and
-- type from the Station inventory and the entire verified # handle token.
local target, group, popup = [[<station name>]], [[<station type>]], [[<helper handle>]]
local remoteDisplay = 1 -- Substitute the intended display index on the receiving desk.

local lists = ObjectList([[Station]])
local ip, matches = nil, 0
if lists and #lists == 1 then
    for _, g in ipairs(lists[1]:Children()) do
        if g.name == group then
            for _, h in ipairs(g:Children()) do
                if h.name == target then
                    ip = h:Get([[IP]], Enums.Roles.Display)
                    matches = matches + 1
                end
            end
        end
    end
end
if matches ~= 1 or not ip or ip == [[]] then
    Printf([[Alert: destination is not uniquely available: ]] .. target)
    return
end

local here = Root().MAnetSocket:Get([[PRIMARYIP]], Enums.Roles.Display)
if here == ip then
    CmdIndirect([[Go+ ]] .. popup, nil, GetFocusDisplay() or GetDisplayByIndex(remoteDisplay))
else
    local q = string.char(34)
    local payload = [[Lua ]] .. q .. [[CmdIndirect([=[Go+ ]] .. popup
        .. [[]=],nil,GetDisplayByIndex(]] .. remoteDisplay .. [[))]] .. q
    if not RemoteCommand(ip, payload) then
        Printf([[Alert: RemoteCommand failed for ]] .. target)
    end
end
