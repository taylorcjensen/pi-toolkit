-- Read-only object properties. Feedback is hex-framed to preserve arbitrary UTF-8
-- and avoid both fixed-width tables and the target's invalid ExportJson output.
local function hex(value)
    if value == nil then return '~' end
    return (tostring(value):gsub('.', function(byte)
        return string.format('%02x', string.byte(byte))
    end))
end

local function query(selector, properties, prefix, unique, with_children_count)
    local pool = DataPool()
    Printf(prefix .. ' POOL ' .. hex(pool and pool:Get('No')) .. ':' .. hex(pool and pool:Get('Name')))
    local objects = ObjectList(selector)
    assert(type(objects) == 'table', 'ObjectList returned nil; inspect the pool inventory before claiming absence.')
    local selected, emitted, encoded_bytes = 0, 0, 0
    local seen = {}
    for _, object in pairs(objects) do
        selected = selected + 1
        assert(selected <= 10000, 'Object query exceeds the bounded read size; select a smaller range.')
        assert(#properties <= 32, 'Too many properties; select fewer fields.')
        local values = {}
        for _, property in ipairs(properties) do
            local raw = object:Get(property)
            local display = object:Get(property, Enums.Roles.Display)
            if (raw ~= nil and #tostring(raw) > 64000) or (display ~= nil and #tostring(display) > 64000) then
                Printf(prefix .. ' ERROR ' .. hex('Property exceeds the bounded read size: ' .. property))
                return
            end
            values[#values + 1] = hex(raw)
            values[#values + 1] = hex(display)
        end
        local row = table.concat(values, ':')
        if not unique or not seen[row] then
            seen[row] = true
            emitted = emitted + 1
            encoded_bytes = encoded_bytes + #row
            assert(encoded_bytes <= 1000000, 'Property feedback exceeds the bounded read size; select fewer objects or fields.')
            local count = with_children_count and (' ' .. object:Count()) or ''
            Printf(prefix .. ' ROW ' .. emitted .. ' ' .. #row .. count)
            for offset = 1, #row, 128 do
                Printf(prefix .. ' CHUNK ' .. emitted .. ' ' .. offset .. ' ' .. row:sub(offset, offset + 127))
            end
            Printf(prefix .. ' ENDROW ' .. emitted)
        end
    end
    Printf(prefix .. ' END objects=' .. selected .. ' rows=' .. emitted)
end

return function(selector, properties, prefix, unique, with_children_count)
    local ok, message = pcall(query, selector, properties, prefix, unique, with_children_count)
    if not ok then Printf(prefix .. ' ERROR ' .. hex(tostring(message):gsub('^.-:%d+: ?', ''):sub(1, 80))) end
end
